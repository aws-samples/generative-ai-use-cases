import { Stack, StackProps, RemovalPolicy } from 'aws-cdk-lib';
import { Construct } from 'constructs';
import * as cdk from 'aws-cdk-lib';
import * as lambda from 'aws-cdk-lib/aws-lambda';
import * as bedrock from 'aws-cdk-lib/aws-bedrock';
import * as oss from 'aws-cdk-lib/aws-opensearchserverless';
import * as s3 from 'aws-cdk-lib/aws-s3';
import * as s3Deploy from 'aws-cdk-lib/aws-s3-deployment';
import * as iam from 'aws-cdk-lib/aws-iam';
import * as fs from 'fs';
import * as path from 'path';
import { ProcessedStackInput } from './stack-input';
import {
  KNOWLEDGE_BASE_DATA_SOURCE_PREFIX,
  LAMBDA_RUNTIME_NODEJS,
  TAG_KEY,
} from '../consts';
import { bedrockModelArn } from './utils/model-id-utils';
import { implicitFilters } from '@generative-ai-use-cases/common';

const UUID = '339C5FED-A1B5-43B6-B40A-5E8E59E5734D';

// Embedding models supported by Bedrock
// Dimension is passed as a prop of the Custom resource, but there is an issue that the type is automatically converted, so it is set to string instead of number.
// https://github.com/aws-cloudformation/cloudformation-coverage-roadmap/issues/1037
const MODEL_VECTOR_MAPPING: { [key: string]: string } = {
  'amazon.titan-embed-text-v1': '1536',
  'amazon.titan-embed-text-v2:0': '1024',
  'cohere.embed-multilingual-v3': '1024',
  'cohere.embed-english-v3': '1024',
};

// The parsingConfiguration has a feature to read images, graphs, and tables embedded in PDF files.
// The prompt for reading can be defined arbitrarily. The following is defined as a const. By changing the prompt according to the environment, you can expect higher accuracy.
// https://docs.aws.amazon.com/bedrock/latest/userguide/kb-chunking-parsing.html#kb-advanced-parsing
const PARSING_PROMPT = `Write the text from the image, graph, and table content in the document, and output it in Markdown syntax, not a code block. Follow the following steps:

1. Carefully examine the provided page.

2. Identify all elements on the page. This includes headings, body text, footnotes, tables, visualizations, captions, and page numbers.

3. Output using Markdown syntax:
- Headings: Use # for main headings, ## for sections, ### for sub-sections, etc.
- Lists: Use * or - for bullet points, and 1. 2. 3. for numbered lists.
- Avoid repetition.
- IMPORTANT:Output in same language as the document.

4. If the element is a Visualization:
- Provide a detailed description in natural language.
- Do not transcribe the text in the Visualization after providing the description.

5. If the element is a Table:
- Create a Markdown table with all rows having the same number of columns.
- Keep the cell placement as faithful as possible.
- Do not split the table into multiple tables.
- If a combined cell spans multiple rows or columns, place the text in the top-left cell and output ' ' for other cells.
- Use | for column separators and |-|-| for header row separators.
- If a cell contains multiple items, list them in separate rows.
- If a table has a sub-header, separate the sub-header from the header on a different row.

6. If the element is a Paragraph:
- Transcribe the text elements as they appear.

7. If the element is a Header, Footer, Footnote, or Page Number:
- Transcribe the text elements as they appear.

Output Example:

A bar chart showing annual sales with the Y-axis labeled "Sales ($million)" and the X-axis labeled "Year". The chart has bars for 2018 ($12M), 2019 ($18M), 2020 ($8M), and 2021 ($22M).
Figure 3: This chart shows annual sales in millions of dollars. 2020 was significantly reduced due to the COVID-19 pandemic.

Annual Report
Financial Highlights
Revenue: $40M
Profit: $12M
EPS: $1.25
| | 12/31 ended year | |

2021	2022
Cash Flow:		
Operating Activity	$ 46,327	$ 46,752
Investing Activity	(58,154)	(37,601)
Financial Activity	6,291	9,718`;

// Max OCUs of the NextGen collection group (indexing and search each)
const NEXTGEN_MAX_OCU = 16;

const EMBEDDING_MODELS = Object.keys(MODEL_VECTOR_MAPPING);

interface OpenSearchServerlessIndexProps {
  readonly collectionId: string;
  readonly vectorIndexName: string;
  readonly vectorField: string;
  readonly metadataField: string;
  readonly textField: string;
  readonly vectorDimension: string;
  readonly ragKnowledgeBaseBinaryVector: boolean;
  readonly collectionEndpoint: string;
  readonly generation: 'classic' | 'nextgen';
}

class OpenSearchServerlessIndex extends Construct {
  public readonly customResourceHandler: lambda.IFunction;
  public readonly customResource: cdk.CustomResource;

  constructor(
    scope: Construct,
    id: string,
    props: OpenSearchServerlessIndexProps
  ) {
    super(scope, id);

    const customResourceHandler = new lambda.SingletonFunction(
      this,
      'OpenSearchServerlessIndex',
      {
        runtime: LAMBDA_RUNTIME_NODEJS,
        code: lambda.Code.fromAsset('custom-resources/opensearch-index'),
        handler: 'oss-index.handler',
        uuid: UUID,
        lambdaPurpose: 'OpenSearchServerlessIndex',
        timeout: cdk.Duration.minutes(15),
      }
    );

    const customResource = new cdk.CustomResource(this, 'CustomResource', {
      serviceToken: customResourceHandler.functionArn,
      resourceType: 'Custom::OssIndex',
      properties: props,
    });

    this.customResourceHandler = customResourceHandler;
    this.customResource = customResource;
  }
}

/**
 * The sample documents for a managed knowledge base. Its metadata takes
 * strings, numbers and string lists only, and a metadata file with a boolean
 * fails the whole document, so the boolean attributes of the samples are left
 * out of what is uploaded. The documents themselves are uploaded as they are.
 */
const managedKnowledgeBaseSampleDocs = (dir: string): s3Deploy.ISource[] => {
  const metadataFiles: string[] = [];
  const walk = (relative: string) => {
    for (const entry of fs.readdirSync(path.join(dir, relative), {
      withFileTypes: true,
    })) {
      const child = path.join(relative, entry.name);
      if (entry.isDirectory()) walk(child);
      else if (entry.name.endsWith('.metadata.json')) metadataFiles.push(child);
    }
  };
  walk('');

  return [
    s3Deploy.Source.asset(dir, { exclude: ['**/*.metadata.json'] }),
    ...metadataFiles.map((file) => {
      const metadata = JSON.parse(
        fs.readFileSync(path.join(dir, file), 'utf-8')
      ) as { metadataAttributes?: Record<string, unknown> };
      const attributes = Object.fromEntries(
        Object.entries(metadata.metadataAttributes ?? {}).filter(
          ([, value]) => typeof value !== 'boolean'
        )
      );
      return s3Deploy.Source.jsonData(file.split(path.sep).join('/'), {
        ...metadata,
        metadataAttributes: attributes,
      });
    }),
  ];
};

export interface RagKnowledgeBaseStackProps extends StackProps {
  params: ProcessedStackInput;
  collectionName?: string;
  vectorIndexName?: string;
  vectorField?: string;
  metadataField?: string;
  textField?: string;
}

export class RagKnowledgeBaseStack extends Stack {
  public readonly knowledgeBaseId: string;
  public readonly dataSourceBucketName: string;

  constructor(scope: Construct, id: string, props: RagKnowledgeBaseStackProps) {
    super(scope, id, props);

    const {
      env,
      embeddingModelId,
      ragKnowledgeBaseStorageType,
      ragKnowledgeBaseSyncSchedule,
      ragKnowledgeBaseStandbyReplicas,
      ragKnowledgeBaseAdvancedParsing,
      ragKnowledgeBaseAdvancedParsingModelId,
      ragKnowledgeBaseImplicitFilterModelId,
      ragKnowledgeBaseBinaryVector,
      ragKnowledgeBaseOpenSearchGeneration,
      crossAccountBedrockRoleArn,
      tagKey,
      tagValue,
    } = props.params;

    const useS3Vectors = ragKnowledgeBaseStorageType === 's3vectors';
    // A managed knowledge base has no vector store of ours: Bedrock keeps the
    // vectors and runs its own embedding model.
    const useManaged = ragKnowledgeBaseStorageType === 'managed';
    const useOpenSearch = !useS3Vectors && !useManaged;

    if (!useManaged && typeof embeddingModelId !== 'string') {
      throw new Error(
        'Knowledge Base RAG is enabled, but embeddingModelId is not specified'
      );
    }

    if (!useManaged && !EMBEDDING_MODELS.includes(embeddingModelId)) {
      throw new Error(
        `embeddingModelId is invalid (valid embeddingModelId: ${EMBEDDING_MODELS})`
      );
    }

    if (crossAccountBedrockRoleArn) {
      throw new Error(
        'With `crossAccountBedrockRoleArn` specified, you must use an existing knowledge base. Create a knowledge base in your Bedrock account and provide its `knowledgeBaseId`.'
      );
    }

    if (useS3Vectors && ragKnowledgeBaseBinaryVector) {
      throw new Error(
        'Binary vector (ragKnowledgeBaseBinaryVector) is not supported with S3 Vectors storage backend. Set ragKnowledgeBaseBinaryVector to false or use opensearch storage type.'
      );
    }

    const collectionName =
      props.collectionName ?? `generative-ai-use-cases-jp${env.toLowerCase()}`;
    const vectorIndexName =
      props.vectorIndexName ?? 'bedrock-knowledge-base-default';
    const vectorField =
      props.vectorField ?? 'bedrock-knowledge-base-default-vector';
    const textField = props.textField ?? 'AMAZON_BEDROCK_TEXT_CHUNK';
    const metadataField = props.metadataField ?? 'AMAZON_BEDROCK_METADATA';

    const knowledgeBaseRole = new iam.Role(this, 'KnowledgeBaseRole', {
      assumedBy: new iam.ServicePrincipal('bedrock.amazonaws.com'),
    });

    if (
      ragKnowledgeBaseAdvancedParsing &&
      typeof ragKnowledgeBaseAdvancedParsingModelId !== 'string'
    ) {
      throw new Error(
        'Knowledge Base RAG Advanced Parsing is enabled, but ragKnowledgeBaseAdvancedParsingModelId is not specified or is not a string'
      );
    }

    // OpenSearch resources (not needed when using S3 Vectors or a managed knowledge base)
    let collection: oss.CfnCollection | undefined;
    let ossIndex: OpenSearchServerlessIndex | undefined;

    if (useOpenSearch) {
      const useNextGen = ragKnowledgeBaseOpenSearchGeneration === 'nextgen';
      // A fixed-name collection cannot be replaced under the same name, so
      // NextGen gets its own name. The policies cover both names.
      const ossCollectionName = useNextGen
        ? `${collectionName.slice(0, 29)}-ng`
        : collectionName;
      const policyCollectionNames = [
        ...new Set([collectionName, ossCollectionName]),
      ];

      // NextGen is set on the group. Min 0 OCU lets it scale to zero.
      let collectionGroup: oss.CfnCollectionGroup | undefined;
      if (useNextGen) {
        collectionGroup = new oss.CfnCollectionGroup(this, 'CollectionGroup', {
          name: ossCollectionName,
          description: 'GenU NextGen Collection Group',
          generation: 'NEXTGEN',
          standbyReplicas: 'ENABLED',
          capacityLimits: {
            minIndexingCapacityInOcu: 0,
            maxIndexingCapacityInOcu: NEXTGEN_MAX_OCU,
            minSearchCapacityInOcu: 0,
            maxSearchCapacityInOcu: NEXTGEN_MAX_OCU,
          },
        });
      }

      collection = new oss.CfnCollection(this, 'Collection', {
        name: ossCollectionName,
        description: 'GenU Collection',
        type: 'VECTORSEARCH',
        ...(useNextGen
          ? { collectionGroupName: ossCollectionName }
          : {
              standbyReplicas: ragKnowledgeBaseStandbyReplicas
                ? 'ENABLED'
                : 'DISABLED',
            }),
        // Do not specify tags here to avoid CloudFormation replacement errors
      });
      if (collectionGroup) {
        collection.addDependency(collectionGroup);
      }

      ossIndex = new OpenSearchServerlessIndex(this, 'OssIndex', {
        collectionId: collection.ref,
        vectorIndexName,
        vectorField,
        textField,
        metadataField,
        vectorDimension: MODEL_VECTOR_MAPPING[embeddingModelId],
        ragKnowledgeBaseBinaryVector,
        collectionEndpoint: collection.attrCollectionEndpoint,
        generation: useNextGen ? 'nextgen' : 'classic',
      });

      ossIndex.customResourceHandler.addToRolePolicy(
        new iam.PolicyStatement({
          effect: iam.Effect.ALLOW,
          resources: [cdk.Token.asString(collection.getAtt('Arn'))],
          actions: ['aoss:APIAccessAll'],
        })
      );

      const accessPolicy = new oss.CfnAccessPolicy(this, 'AccessPolicy', {
        name: collectionName,
        policy: JSON.stringify([
          {
            Rules: [
              {
                Resource: policyCollectionNames.map((n) => `collection/${n}`),
                Permission: [
                  'aoss:DescribeCollectionItems',
                  'aoss:CreateCollectionItems',
                  'aoss:UpdateCollectionItems',
                ],
                ResourceType: 'collection',
              },
              {
                Resource: policyCollectionNames.map((n) => `index/${n}/*`),
                Permission: [
                  'aoss:UpdateIndex',
                  'aoss:DescribeIndex',
                  'aoss:ReadDocument',
                  'aoss:WriteDocument',
                  'aoss:CreateIndex',
                  'aoss:DeleteIndex',
                ],
                ResourceType: 'index',
              },
            ],
            Principal: [
              knowledgeBaseRole.roleArn,
              ossIndex.customResourceHandler.role?.roleArn,
            ],
            Description: '',
          },
        ]),
        type: 'data',
      });

      const networkPolicy = new oss.CfnSecurityPolicy(this, 'NetworkPolicy', {
        name: collectionName,
        policy: JSON.stringify([
          {
            Rules: [
              {
                Resource: policyCollectionNames.map((n) => `collection/${n}`),
                ResourceType: 'collection',
              },
              {
                Resource: policyCollectionNames.map((n) => `collection/${n}`),
                ResourceType: 'dashboard',
              },
            ],
            AllowFromPublic: true,
          },
        ]),
        type: 'network',
      });

      const encryptionPolicy = new oss.CfnSecurityPolicy(
        this,
        'EncryptionPolicy',
        {
          name: collectionName,
          policy: JSON.stringify({
            Rules: [
              {
                Resource: policyCollectionNames.map((n) => `collection/${n}`),
                ResourceType: 'collection',
              },
            ],
            AWSOwnedKey: true,
          }),
          type: 'encryption',
        }
      );

      collection.node.addDependency(accessPolicy);
      collection.node.addDependency(networkPolicy);
      collection.node.addDependency(encryptionPolicy);

      // Apply tags via AWS SDK to avoid CloudFormation replacement errors
      const tagApplier = new lambda.SingletonFunction(this, 'TagApplier', {
        runtime: LAMBDA_RUNTIME_NODEJS,
        code: lambda.Code.fromAsset('custom-resources/apply-tags'),
        handler: 'apply-tags.handler',
        uuid: 'E2488E36-B465-4D1F-9D1C-89FB99F1CC01',
        lambdaPurpose: 'ApplyTagsToResources',
        timeout: cdk.Duration.minutes(5),
      });

      const applyTagsResource = new cdk.CustomResource(this, 'ApplyTags', {
        serviceToken: tagApplier.functionArn,
        resourceType: 'Custom::ApplyTags',
        properties: {
          tag: {
            key: tagKey || TAG_KEY,
            value: tagValue || '', // Pass empty string when tagValue is unset
          },
          collectionId: collection.ref,
          region: this.region,
          accountId: this.account,
        },
      });

      // Ensure tag application happens after collection creation
      applyTagsResource.node.addDependency(collection);

      // Grant permissions to apply and remove tags
      tagApplier.addToRolePolicy(
        new iam.PolicyStatement({
          effect: iam.Effect.ALLOW,
          resources: [
            `arn:aws:aoss:${this.region}:${this.account}:collection/${collection.ref}`,
          ],
          actions: [
            'aoss:TagResource',
            'aoss:UntagResource',
            'aoss:ListTagsForResource',
          ],
        })
      );
    }

    // S3 Vectors resources (only created when using S3 Vectors)
    const s3VectorBucketName = `${collectionName}-s3vectors`;
    const s3VectorIndexName = `${collectionName}-s3vectors-index`;
    const s3VectorBucketArn = `arn:aws:s3vectors:${this.region}:${this.account}:bucket/${s3VectorBucketName}`;
    const s3VectorIndexArn = `${s3VectorBucketArn}/index/${s3VectorIndexName}`;

    let vectorBucket: cdk.CfnResource | undefined;
    let vectorIndex: cdk.CfnResource | undefined;

    if (useS3Vectors) {
      vectorBucket = new cdk.CfnResource(this, 'S3VectorBucket', {
        type: 'AWS::S3Vectors::VectorBucket',
        properties: {
          VectorBucketName: s3VectorBucketName,
        },
      });

      vectorIndex = new cdk.CfnResource(this, 'S3VectorIndex', {
        type: 'AWS::S3Vectors::Index',
        properties: {
          VectorBucketName: s3VectorBucketName,
          IndexName: s3VectorIndexName,
          DataType: 'float32',
          Dimension: parseInt(MODEL_VECTOR_MAPPING[embeddingModelId], 10),
          DistanceMetric: 'cosine',
          MetadataConfiguration: {
            NonFilterableMetadataKeys: [
              'AMAZON_BEDROCK_TEXT',
              'AMAZON_BEDROCK_METADATA',
            ],
          },
        },
      });

      vectorIndex.addDependency(vectorBucket);
    }

    const accessLogsBucket = new s3.Bucket(this, 'DataSourceAccessLogsBucket', {
      blockPublicAccess: s3.BlockPublicAccess.BLOCK_ALL,
      encryption: s3.BucketEncryption.S3_MANAGED,
      autoDeleteObjects: true,
      removalPolicy: RemovalPolicy.DESTROY,
      objectOwnership: s3.ObjectOwnership.OBJECT_WRITER,
      enforceSSL: true,
    });

    const dataSourceBucket = new s3.Bucket(this, 'DataSourceBucket', {
      blockPublicAccess: s3.BlockPublicAccess.BLOCK_ALL,
      encryption: s3.BucketEncryption.S3_MANAGED,
      autoDeleteObjects: true,
      removalPolicy: cdk.RemovalPolicy.DESTROY,
      objectOwnership: s3.ObjectOwnership.OBJECT_WRITER,
      serverAccessLogsBucket: accessLogsBucket,
      serverAccessLogsPrefix: 'AccessLogs/',
      enforceSSL: true,
    });

    // A managed knowledge base embeds with a service-managed model
    if (!useManaged) {
      knowledgeBaseRole.addToPolicy(
        new iam.PolicyStatement({
          effect: iam.Effect.ALLOW,
          resources: ['*'],
          actions: ['bedrock:InvokeModel'],
        })
      );
    }

    // Bedrock looks up the inference profile with the Knowledge Base role
    // when Advanced Parsing uses a cross-Region inference profile.
    const parsingModelArn = bedrockModelArn({
      modelId: ragKnowledgeBaseAdvancedParsingModelId as string,
      region: this.region,
      account: this.account,
    });
    if (
      ragKnowledgeBaseAdvancedParsing &&
      parsingModelArn.includes(':inference-profile/')
    ) {
      knowledgeBaseRole.addToPolicy(
        new iam.PolicyStatement({
          effect: iam.Effect.ALLOW,
          resources: [parsingModelArn],
          actions: ['bedrock:GetInferenceProfile'],
        })
      );
    }

    // The implicit filter model is also looked up with the Knowledge Base role
    const implicitFilterModelArn = bedrockModelArn({
      modelId: ragKnowledgeBaseImplicitFilterModelId,
      region: this.region,
      account: this.account,
    });
    if (
      implicitFilters.length > 0 &&
      implicitFilterModelArn.includes(':inference-profile/')
    ) {
      knowledgeBaseRole.addToPolicy(
        new iam.PolicyStatement({
          effect: iam.Effect.ALLOW,
          resources: [implicitFilterModelArn],
          actions: ['bedrock:GetInferenceProfile'],
        })
      );
    }

    if (useOpenSearch && collection) {
      knowledgeBaseRole.addToPolicy(
        new iam.PolicyStatement({
          effect: iam.Effect.ALLOW,
          resources: [cdk.Token.asString(collection.getAtt('Arn'))],
          actions: ['aoss:APIAccessAll'],
        })
      );
    }

    if (useS3Vectors) {
      knowledgeBaseRole.addToPolicy(
        new iam.PolicyStatement({
          effect: iam.Effect.ALLOW,
          resources: [s3VectorBucketArn, s3VectorIndexArn],
          actions: [
            's3vectors:CreateIndex',
            's3vectors:DeleteIndex',
            's3vectors:GetIndex',
            's3vectors:ListIndexes',
            's3vectors:QueryVectors',
            's3vectors:GetVectors',
            's3vectors:PutVectors',
            's3vectors:DeleteVectors',
            's3vectors:ListVectors',
          ],
        })
      );
    }

    knowledgeBaseRole.addToPolicy(
      new iam.PolicyStatement({
        effect: iam.Effect.ALLOW,
        resources: [`arn:aws:s3:::${dataSourceBucket.bucketName}`],
        actions: ['s3:ListBucket'],
      })
    );

    knowledgeBaseRole.addToPolicy(
      new iam.PolicyStatement({
        effect: iam.Effect.ALLOW,
        resources: [`arn:aws:s3:::${dataSourceBucket.bucketName}/*`],
        actions: ['s3:GetObject'],
      })
    );

    // Append a suffix to the KB name for each storage type to avoid name
    // collision during CloudFormation Replacement (the type is immutable)
    const knowledgeBaseName = useS3Vectors
      ? `${collectionName}-s3vectors`
      : useManaged
        ? `${collectionName}-managed`
        : ragKnowledgeBaseOpenSearchGeneration === 'nextgen'
          ? `${collectionName}-nextgen`
          : collectionName;

    const knowledgeBase = useManaged
      ? new bedrock.CfnKnowledgeBase(this, 'KnowledgeBase', {
          name: knowledgeBaseName,
          roleArn: knowledgeBaseRole.roleArn,
          knowledgeBaseConfiguration: {
            type: 'MANAGED',
            managedKnowledgeBaseConfiguration: {
              embeddingModelType: 'MANAGED',
            },
          },
        })
      : new bedrock.CfnKnowledgeBase(this, 'KnowledgeBase', {
          name: knowledgeBaseName,
          roleArn: knowledgeBaseRole.roleArn,
          knowledgeBaseConfiguration: {
            type: 'VECTOR',
            vectorKnowledgeBaseConfiguration: {
              embeddingModelArn: `arn:aws:bedrock:${this.region}::foundation-model/${embeddingModelId}`,
              ...(ragKnowledgeBaseBinaryVector
                ? {
                    embeddingModelConfiguration: {
                      bedrockEmbeddingModelConfiguration: {
                        embeddingDataType: 'BINARY',
                      },
                    },
                  }
                : {}),
            },
          },
          storageConfiguration: useS3Vectors
            ? {
                type: 'S3_VECTORS',
                s3VectorsConfiguration: {
                  vectorBucketArn: s3VectorBucketArn,
                  indexArn: s3VectorIndexArn,
                },
              }
            : {
                type: 'OPENSEARCH_SERVERLESS',
                opensearchServerlessConfiguration: {
                  collectionArn: cdk.Token.asString(collection!.getAtt('Arn')),
                  fieldMapping: {
                    metadataField,
                    textField,
                    vectorField,
                  },
                  vectorIndexName,
                },
              },
        });

    if (useManaged) {
      // A managed knowledge base reads S3 through its own connector, and
      // parses and chunks the documents itself
      new bedrock.CfnDataSource(this, 'DataSource', {
        dataSourceConfiguration: {
          type: 'MANAGED_KNOWLEDGE_BASE_CONNECTOR',
          managedKnowledgeBaseConnectorConfiguration: {
            connectorParameters: {
              type: 'S3',
              version: '1',
              connectionConfiguration: {
                bucketName: dataSourceBucket.bucketName,
                // Required even for a bucket in the same account, although
                // the connector documentation lists it for cross-account use
                bucketOwnerAccountId: this.account,
              },
              filterConfiguration: {
                inclusionPrefixes: [KNOWLEDGE_BASE_DATA_SOURCE_PREFIX],
              },
            },
            // Picks up documents added to or changed in the bucket without
            // anyone having to start the sync
            ...(ragKnowledgeBaseSyncSchedule === 'daily' && {
              syncSchedule: { daily: {} },
            }),
          },
        },
        knowledgeBaseId: knowledgeBase.ref,
        name: 's3-data-source',
      });
    } else
      new bedrock.CfnDataSource(this, 'DataSource', {
        dataSourceConfiguration: {
          s3Configuration: {
            bucketArn: `arn:aws:s3:::${dataSourceBucket.bucketName}`,
            inclusionPrefixes: [KNOWLEDGE_BASE_DATA_SOURCE_PREFIX],
          },
          type: 'S3',
        },
        vectorIngestionConfiguration: {
          ...(ragKnowledgeBaseAdvancedParsing
            ? {
                // Enable Advanced Parsing only if it is enabled
                parsingConfiguration: {
                  parsingStrategy: 'BEDROCK_FOUNDATION_MODEL',
                  bedrockFoundationModelConfiguration: {
                    modelArn: parsingModelArn,
                    parsingPrompt: {
                      parsingPromptText: PARSING_PROMPT,
                    },
                  },
                },
              }
            : {}),
          // If you want to change the chunking strategy, uncomment the following and adjust the various parameters to build an environment suitable for your needs.
          // The following 4 types of chunking strategies are available.
          // - Default (no specification)
          // - Semantic Chunk
          // - Hierarchical Chunk
          // - Standard Chunk
          // Please refer to the following Document for details.
          // https://docs.aws.amazon.com/bedrock/latest/userguide/kb-chunking-parsing.html
          // https://docs.aws.amazon.com/cdk/api/v2/docs/aws-cdk-lib.aws_bedrock.CfnDataSource.ChunkingConfigurationProperty.html
          //
          // Semantic Chunk
          // chunkingConfiguration: {
          //   chunkingStrategy: 'SEMANTIC',
          //   semanticChunkingConfiguration: {
          //     maxTokens: 300,
          //     bufferSize: 0,
          //     breakpointPercentileThreshold: 95,
          //   },
          // },
          //
          // Hierarchical Chunk
          // chunkingConfiguration: {
          //   chunkingStrategy: 'HIERARCHICAL',
          //   hierarchicalChunkingConfiguration: {
          //     levelConfigurations: [
          //       {
          //         maxTokens: 1500, // Max Token size of the parent chunk
          //       },
          //       {
          //         maxTokens: 300, // Max Token size of the child chunk
          //       },
          //     ],
          //     overlapTokens: 60,
          //   },
          // },
          //
          // Standard Chunk
          // chunkingConfiguration: {
          //   chunkingStrategy: 'FIXED_SIZE',
          //   fixedSizeChunkingConfiguration: {
          //     maxTokens: 300,
          //     overlapPercentage: 10,
          //   },
          // },
        },
        knowledgeBaseId: knowledgeBase.ref,
        name: 's3-data-source',
      });

    // The Web Crawler sample data source was removed: starting September 30, 2026,
    // new Web Crawler connectors can no longer be created on customer-managed
    // knowledge bases.
    // https://docs.aws.amazon.com/bedrock/latest/userguide/webcrawl-data-source-connector.html

    if (useOpenSearch && collection && ossIndex) {
      knowledgeBase.addDependency(collection);
      knowledgeBase.node.addDependency(ossIndex.customResource);
    }

    if (useS3Vectors && vectorIndex) {
      knowledgeBase.node.addDependency(vectorIndex);
    }

    // Ensure IAM policy is propagated before creating Knowledge Base
    const defaultPolicy = knowledgeBaseRole.node.findChild('DefaultPolicy');
    knowledgeBase.node.addDependency(defaultPolicy);

    new s3Deploy.BucketDeployment(this, 'DeployDocs', {
      sources: useManaged
        ? managedKnowledgeBaseSampleDocs('./rag-docs')
        : [s3Deploy.Source.asset('./rag-docs')],
      destinationBucket: dataSourceBucket,
      // There is a possibility that access logs are still in the same Bucket from the previous configuration, so this setting is left.
      exclude: ['AccessLogs/*', 'logs*'],
      prune: false,
      memoryLimit: 1024,
    });

    this.knowledgeBaseId = knowledgeBase.ref;
    this.dataSourceBucketName = dataSourceBucket.bucketName;
  }
}
