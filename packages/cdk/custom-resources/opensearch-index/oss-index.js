const { defaultProvider } = require('@aws-sdk/credential-provider-node');
const { Client } = require('@opensearch-project/opensearch');
const { AwsSigv4Signer } = require('@opensearch-project/opensearch/aws');

const sleep = (msec) => new Promise((resolve) => setTimeout(resolve, msec));

const updateStatus = async (event, status, reason, physicalResourceId) => {
  const body = JSON.stringify({
    Status: status,
    Reason: reason,
    PhysicalResourceId: physicalResourceId,
    StackId: event.StackId,
    RequestId: event.RequestId,
    LogicalResourceId: event.LogicalResourceId,
    NoEcho: false,
    Data: {},
  });

  const res = await fetch(event.ResponseURL, {
    method: 'PUT',
    body,
    headers: {
      'Content-Type': '',
      'Content-Length': body.length.toString(),
    },
  });

  // For recording failures
  console.log(res);
  console.log(await res.text());
};

// NextGen collections reject `engine` (faiss is fixed) and `mode`, so the
// method only carries the algorithm name and the space type.
const createIndex = async (client, props, isNextGen) => {
  // parse number/boolean props
  const vectorDimension = Number(props.vectorDimension);
  const ragKnowledgeBaseBinaryVector =
    props.ragKnowledgeBaseBinaryVector.toLowerCase() === 'true';

  // A new collection may reject requests until its data access policy is
  // propagated (403), so retry for about a minute.
  const create = () =>
    client.indices.create({
      index: props.vectorIndexName,
      body: {
        mappings: {
          properties: {
            [props.metadataField]: {
              type: 'text',
              index: false,
            },
            [props.textField]: {
              type: 'text',
              analyzer: 'custom_kuromoji_analyzer',
            },
            [props.vectorField]: {
              type: 'knn_vector',
              dimension: vectorDimension,
              ...(ragKnowledgeBaseBinaryVector ? { data_type: 'binary' } : {}),
              method: {
                ...(isNextGen ? {} : { engine: 'faiss' }),
                space_type: ragKnowledgeBaseBinaryVector ? 'hamming' : 'l2',
                name: 'hnsw',
                parameters: {},
              },
            },
          },
        },
        settings: {
          index: {
            knn: true,
            analysis: {
              analyzer: {
                custom_kuromoji_analyzer: {
                  type: 'custom',
                  tokenizer: 'kuromoji_tokenizer',
                  filter: [
                    'kuromoji_baseform',
                    'kuromoji_part_of_speech',
                    'kuromoji_stemmer',
                    'lowercase',
                    'ja_stop',
                  ],
                  char_filter: [
                    'kuromoji_iteration_mark',
                    'icu_normalizer',
                    'html_strip',
                  ],
                },
              },
            },
          },
        },
      },
    });

  for (let attempt = 1; ; attempt++) {
    try {
      await create();
      return;
    } catch (e) {
      if (e?.statusCode !== 403 || attempt >= 6) throw e;
      console.log(`index creation got 403, retry ${attempt}`);
      await sleep(15 * 1000);
    }
  }
};

// A NextGen collection starts with no search capacity, and Bedrock rejects
// the knowledge base ("storage configuration provided is invalid") while the
// search capacity is still starting. A search wakes it up, and it stays up
// for 10 minutes without requests, which covers the knowledge base creation.
const warmUpSearch = async (client, props) => {
  for (let attempt = 1; attempt <= 20; attempt++) {
    try {
      await client.search({
        index: props.vectorIndexName,
        body: { size: 0, query: { match_all: {} } },
      });
      console.log(`search capacity is up after ${attempt} attempt(s)`);
      return;
    } catch (e) {
      console.log(`search is not ready yet: ${e.message}`);
      await sleep(15 * 1000);
    }
  }
  throw new Error('Search on the new index did not succeed');
};

exports.handler = async (event, context) => {
  // For recording failures
  console.log(event);

  const props = event.ResourceProperties;
  const collectionId = props.collectionId;
  const region = process.env.AWS_DEFAULT_REGION;
  const isNextGen = props.generation === 'nextgen';
  const client = new Client({
    ...AwsSigv4Signer({
      region,
      service: 'aoss',
      getCredentials: () => {
        const credentialsProvider = defaultProvider();
        return credentialsProvider();
      },
    }),
    node:
      props.collectionEndpoint ||
      `https://${collectionId}.${region}.aoss.amazonaws.com`,
  });

  try {
    switch (event.RequestType) {
      case 'Create':
        await createIndex(client, props, isNextGen);
        await sleep(60 * 1000); // sleep 60s to confirm the creation
        if (isNextGen) await warmUpSearch(client, props);
        await updateStatus(
          event,
          'SUCCESS',
          'Successfully created',
          props.vectorIndexName
        );
        break;
      case 'Update':
        // The collection was replaced (e.g. classic -> NextGen): its index is
        // new and must be created. Otherwise there is nothing to update.
        if (event.OldResourceProperties?.collectionId !== collectionId) {
          await createIndex(client, props, isNextGen);
          await sleep(60 * 1000);
          if (isNextGen) await warmUpSearch(client, props);
          await updateStatus(
            event,
            'SUCCESS',
            'Successfully created in the new collection',
            props.vectorIndexName
          );
          break;
        }
        await updateStatus(
          event,
          'SUCCESS',
          'Update operation is not supported',
          props.vectorIndexName
        );
        break;
      case 'Delete':
        const index = event.PhysicalResourceId;
        await client.indices.delete({
          index,
        });
        await updateStatus(event, 'SUCCESS', 'Successfully deleted', index);
        break;
    }
  } catch (e) {
    console.log('---- Error');
    console.log(e);

    const physicalResourceId =
      props.vectorIndexName || event.PhysicalResourceId;
    await updateStatus(event, 'FAILED', e.message, physicalResourceId);
  }
};
