"""Per-user output files.

Files an agent writes for its answer are stored in the file bucket under the
caller's prefix, `users/<sub>/agent-outputs/<uuid>/<fileName>`, the same layout
`agentOutputKey` in `packages/common/src/storage/file-keys.ts` produces.
`<sub>` is the Cognito `sub` of the caller's id token, verified here against
the user pool, so the key always belongs to who asked for the file.
"""

import json
import logging
import os
import re
import uuid
from functools import lru_cache
from urllib.parse import quote

import boto3
import jwt
from botocore.exceptions import ClientError

logger = logging.getLogger(__name__)

MAX_FILE_NAME_LENGTH = 200
JWKS_TIMEOUT_SECONDS = 5

# encodeURIComponent leaves these unescaped (letters, digits and `-_.~` are
# always safe for quote()).
_URI_COMPONENT_SAFE = "!*'()"


@lru_cache(maxsize=4)
def _jwks_client(issuer: str) -> jwt.PyJWKClient:
    # A short timeout: a closed network that cannot reach Cognito fails fast.
    return jwt.PyJWKClient(f"{issuer}/.well-known/jwks.json", cache_keys=True, timeout=JWKS_TIMEOUT_SECONDS)


def verified_user_sub(id_token: str | None, user_pool_id: str | None, client_id: str | None) -> str | None:
    """`sub` of a valid id token for this user pool and client, else None."""
    if not id_token or not user_pool_id or not client_id:
        return None
    region = user_pool_id.split("_", 1)[0]
    issuer = f"https://cognito-idp.{region}.amazonaws.com/{user_pool_id}"
    try:
        signing_key = _jwks_client(issuer).get_signing_key_from_jwt(id_token).key
        claims = jwt.decode(
            id_token,
            signing_key,
            algorithms=["RS256"],
            audience=client_id,
            issuer=issuer,
            options={"require": ["exp", "iss", "aud", "token_use"]},
        )
    except Exception as e:  # invalid token, or JWKS unreachable: deny either way
        logger.warning(f"id token rejected: {type(e).__name__}")
        return None
    if claims.get("token_use") != "id":
        return None
    sub = claims.get("sub")
    return sub if isinstance(sub, str) and sub else None


def sanitize_file_name(name: str) -> str:
    """One path segment, without control characters (mirrors `sanitizeFileName`)."""
    base = re.split(r"[/\\]", name or "")[-1]
    cleaned = re.sub(r"[\x00-\x1f\x7f]", "", base).strip()
    limited = cleaned[-MAX_FILE_NAME_LENGTH:]
    return "file" if limited == "" or re.fullmatch(r"\.+", limited) else limited


def agent_output_key(user_sub: str, file_name: str) -> str:
    owner = quote(user_sub, safe=_URI_COMPONENT_SAFE)
    return f"users/{owner}/agent-outputs/{uuid.uuid4()}/{sanitize_file_name(file_name)}"


def my_files_prefix(user_sub: str) -> str:
    """`users/<sub>/files/`: the user's own files (mirrors `myFilesPrefix`)."""
    owner = quote(user_sub, safe=_URI_COMPONENT_SAFE)
    return f"users/{owner}/files/"


MB = 1024 * 1024

# Defaults of the limits on the user's own files (mirror `DEFAULT_MY_FILE_SIZE_MB`
# and `DEFAULT_MY_FILES_TOTAL_SIZE_GB`)
DEFAULT_MY_FILE_SIZE_MB = 1024
DEFAULT_MY_FILES_TOTAL_SIZE_GB = 10

# Empty object that keeps a folder of the user's files (mirrors `MY_FOLDER_MARKER`)
MY_FOLDER_MARKER = ".keep"


def sanitize_file_path(path: str) -> str:
    """Safe segments of a path such as `project/notes.md` (mirrors `sanitizeFilePath`).

    Empty, `.` and `..` segments are dropped, so the path never leaves the user's files.
    """
    segments = [s.strip() for s in re.split(r"[/\\]", path or "")]
    return "/".join(sanitize_file_name(s) for s in segments if s and not re.fullmatch(r"\.+", s))


def my_file_key(user_sub: str, path: str) -> str:
    """Key of one of the user's own files; the same path is the same file (mirrors `myFileKey`)."""
    return f"{my_files_prefix(user_sub)}{sanitize_file_path(path) or 'file'}"


def my_files_session_policy(bucket: str, user_sub: str) -> dict:
    """A session policy that allows only the user's own files.

    Applied when assuming the My Files role, it narrows the role's access to
    users/*/files/* down to this one user's prefix.
    """
    prefix = my_files_prefix(user_sub)
    return {
        "Version": "2012-10-17",
        "Statement": [
            {"Effect": "Allow", "Action": ["s3:GetObject", "s3:PutObject"], "Resource": f"arn:aws:s3:::{bucket}/{prefix}*"},
            {"Effect": "Allow", "Action": "s3:ListBucket", "Resource": f"arn:aws:s3:::{bucket}", "Condition": {"StringLike": {"s3:prefix": f"{prefix}*"}}},
        ],
    }


def my_files_s3_client(file_config: dict, user_sub: str):
    """An S3 client that can reach only the user's own files.

    Assumes the My Files role (`myFilesRoleArn` in the runtime config) with
    a session policy for this user.
    """
    bucket = file_config["myFilesBucket"]
    region = file_config["fileBucketRegion"]
    role_arn = file_config["myFilesRoleArn"]
    # The regional endpoint, which a closed network reaches through its STS
    # VPC endpoint (there is no route to the global sts.amazonaws.com)
    sts = boto3.client("sts", region_name=region, endpoint_url=f"https://sts.{region}.amazonaws.com")
    credentials = sts.assume_role(
        RoleArn=role_arn,
        RoleSessionName="genu-my-files",
        Policy=json.dumps(my_files_session_policy(bucket, user_sub)),
        DurationSeconds=900,
    )["Credentials"]
    return boto3.client(
        "s3",
        region_name=region,
        aws_access_key_id=credentials["AccessKeyId"],
        aws_secret_access_key=credentials["SecretAccessKey"],
        aws_session_token=credentials["SessionToken"],
    )


class MyFiles:
    """The caller's own files, reached with credentials scoped to the caller.

    The credentials are made on first use, so a request that never touches
    the files does not assume the role.
    """

    def __init__(self, user_sub: str, file_config: dict):
        self.user_sub = user_sub
        self.file_config = file_config
        self.bucket = file_config["myFilesBucket"]
        self.region = file_config["fileBucketRegion"]
        self.prefix = my_files_prefix(user_sub)
        # The deployment's limits (myFilesMaxFileSizeMB, myFilesMaxTotalSizeGB)
        self.max_file_size = int(file_config.get("myFilesMaxFileSizeMB") or DEFAULT_MY_FILE_SIZE_MB) * MB
        self.max_total_size = int(file_config.get("myFilesMaxTotalSizeGB") or DEFAULT_MY_FILES_TOTAL_SIZE_GB) * 1024 * MB
        self._s3 = None

    @classmethod
    def for_caller(cls, user_sub: str | None, file_config: dict | None) -> "MyFiles | None":
        """The caller's files, or None without a verified caller or with My Files off.

        The deployment turns My Files off by leaving `myFilesRoleArn` and
        `myFilesBucket` out of the config.
        """
        if not user_sub or not file_config or not file_config.get("myFilesRoleArn") or not file_config.get("myFilesBucket"):
            return None
        return cls(user_sub, file_config)

    @property
    def s3(self):
        if self._s3 is None:
            self._s3 = my_files_s3_client(self.file_config, self.user_sub)
        return self._s3

    def key(self, name: str) -> str:
        return my_file_key(self.user_sub, name)

    def name(self, key: str) -> str:
        """The path of a key as the user sees it, such as project/notes.md."""
        return key[len(self.prefix) :]

    def get(self, name: str):
        """The object for a name, or None when there is no such file."""
        try:
            return self.s3.get_object(Bucket=self.bucket, Key=self.key(name))
        except self.s3.exceptions.NoSuchKey:
            return None

    def exists(self, key: str) -> bool:
        """Whether a file is at the key. Errors other than "not found" are raised,
        so a failed check never counts as a free name to write over."""
        try:
            self.s3.head_object(Bucket=self.bucket, Key=key)
            return True
        except ClientError as e:
            if e.response.get("Error", {}).get("Code") in ("404", "NoSuchKey", "NotFound"):
                return False
            raise

    def kept(self, key: str, replace: bool) -> str | None:
        """The reply when a file is already at the key and was not to be replaced."""
        if replace or not self.exists(key):
            return None
        return f"{self.name(key)} is already in the user's files and was not replaced. Ask the user, then call again with replace set to true, or use another name."

    def over_limit(self, key: str, size: int) -> str | None:
        """The reply when a file of this size would go over the deployment's limits.

        As for uploads, the file the write replaces does not count.
        """
        if size > self.max_file_size:
            return f"{self.name(key)} was not saved: it is {size} bytes, over the limit of {self.max_file_size} bytes for one file."
        total = 0
        for page in self.s3.get_paginator("list_objects_v2").paginate(Bucket=self.bucket, Prefix=self.prefix):
            total += sum(obj["Size"] for obj in page.get("Contents", []) if obj["Key"] != key)
        if total + size > self.max_total_size:
            return f"{self.name(key)} was not saved: the user's files would go over {self.max_total_size} bytes altogether. Tell the user to delete files they no longer need."
        return None

    def put(self, key: str, body: bytes, **kwargs) -> str:
        """Write the file within the limits, and return the reply for the model."""
        refused = self.over_limit(key, len(body))
        if refused:
            return refused
        self.s3.put_object(Bucket=self.bucket, Key=key, Body=body, **kwargs)
        # No link: the user opens it from My Files in the side menu
        return f"Saved {self.name(key)} in the user's files. The user can open it from My Files in the side menu."


def workspace_file(filepath: str, workspace_dir: str) -> str:
    """The real path of a regular file inside the workspace, else ValueError.

    Resolves `..` and symbolic links first, so a path such as
    `/tmp/ws/../../etc/passwd` or a link out of the workspace is refused.
    """
    root = os.path.realpath(workspace_dir)
    real = os.path.realpath(filepath)
    if os.path.commonpath([root, real]) != root or real == root or not os.path.isfile(real):
        raise ValueError(f"{filepath} is not a file under the {workspace_dir} directory. Files to be uploaded must exist under {workspace_dir}.")
    return real


def upload_new_object(s3_client, filepath: str, bucket: str, key: str) -> None:
    """Create the object; never overwrite one (the bucket grant requires If-None-Match)."""
    with open(filepath, "rb") as body:
        put_new_object(s3_client, body, bucket, key)


def put_new_object(s3_client, body, bucket: str, key: str) -> None:
    """Create the object from bytes or a file object; never overwrite one."""
    s3_client.put_object(Bucket=bucket, Key=key, Body=body, IfNoneMatch="*")


def object_url(bucket: str, region: str, key: str) -> str:
    """HTTPS URL of an object. The key is percent-encoded so the API reads it back exactly."""
    return f"https://{bucket}.s3.{region}.amazonaws.com/{quote(key, safe='/')}"


@lru_cache(maxsize=1)
def _runtime_config(parameter_name: str, region: str) -> dict:
    value = boto3.client("ssm", region_name=region).get_parameter(Name=parameter_name)["Parameter"]["Value"]
    return json.loads(value)


class RuntimeConfigUnavailable(Exception):
    """The runtime is deployed with a config parameter that cannot be read."""


def runtime_config() -> dict | None:
    """User pool and file bucket of the GenU deployment this runtime serves.

    The main stack is deployed after this runtime's stack, so it publishes them
    in an SSM parameter (`RUNTIME_CONFIG_PARAMETER` in `RUNTIME_CONFIG_REGION`)
    instead of an environment variable. Keys: userPoolId, userPoolClientId,
    fileBucket, fileBucketRegion.

    Returns None only when no parameter is configured (local testing). A
    configured parameter that cannot be read (main stack not deployed yet,
    unreachable region, access denied) raises RuntimeConfigUnavailable, so a
    deployed runtime never silently skips verifying the caller.
    """
    name = os.environ.get("RUNTIME_CONFIG_PARAMETER")
    region = os.environ.get("RUNTIME_CONFIG_REGION")
    if not name or not region:
        return None
    try:
        config = _runtime_config(name, region)
    except Exception as e:
        logger.error(f"Cannot read runtime config {name}: {type(e).__name__}")
        raise RuntimeConfigUnavailable(name) from e
    if not all(config.get(k) for k in ("userPoolId", "userPoolClientId", "fileBucket", "fileBucketRegion")):
        _runtime_config.cache_clear()
        raise RuntimeConfigUnavailable(name)
    return config
