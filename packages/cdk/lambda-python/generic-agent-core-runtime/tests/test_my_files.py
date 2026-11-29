"""Agents use only the verified caller's own files (users/<sub>/files/)."""

import io

import pytest
from botocore.exceptions import ClientError

from src import tools as tools_module
from src.tools import ToolManager
from src.user_files import my_file_key, my_files_prefix

CONFIG = {"fileBucket": "file-bucket", "myFilesBucket": "bucket", "fileBucketRegion": "ap-northeast-1", "myFilesRoleArn": "arn:aws:iam::1:role/my-files"}


class FakeS3:
    class exceptions:
        class NoSuchKey(Exception):
            pass

    def __init__(self):
        self.objects = {}

    def put_object(self, Bucket, Key, Body, **kwargs):
        self.objects[Key] = Body

    def get_paginator(self, name):
        objects = self.objects

        class Paginator:
            def paginate(self, Bucket, Prefix):
                yield {"Contents": [{"Key": k, "Size": len(v)} for k, v in objects.items() if k.startswith(Prefix)]}

        return Paginator()

    def head_object(self, Bucket, Key):
        if Key not in self.objects:
            raise ClientError({"Error": {"Code": "404"}}, "HeadObject")
        return {}

    def get_object(self, Bucket, Key):
        if Key not in self.objects:
            raise self.exceptions.NoSuchKey()
        body = self.objects[Key]
        return {"ContentLength": len(body), "Body": io.BytesIO(body)}


@pytest.fixture
def s3(monkeypatch):
    fake = FakeS3()

    class FakeSts:
        def assume_role(self, **kwargs):
            return {"Credentials": {"AccessKeyId": "a", "SecretAccessKey": "s", "SessionToken": "t"}}

    monkeypatch.setattr(tools_module.boto3, "client", lambda service, **kw: FakeSts() if service == "sts" else fake)
    return fake


def by_name(user_sub):
    return {t.tool_name: t for t in ToolManager().get_my_files_tools(user_sub, CONFIG)}


def test_a_name_is_one_file_under_the_callers_prefix():
    assert my_files_prefix("u-1") == "users/u-1/files/"
    assert my_file_key("u-1", "notes.md") == "users/u-1/files/notes.md"
    assert my_file_key("u-1", "project/notes.md") == "users/u-1/files/project/notes.md"
    # A path from the model cannot leave the caller's files
    assert my_file_key("u-1", "../../u-2/files/secret.txt") == "users/u-1/files/u-2/files/secret.txt"
    assert my_file_key("u-1", "..") == "users/u-1/files/file"


def test_no_tools_without_a_verified_caller_or_with_my_files_off():
    assert ToolManager().get_my_files_tools(None, CONFIG) == []
    assert ToolManager().get_my_files_tools("u-1", None) == []
    # The deployment turns My Files off by leaving the role out of the config
    for key in ("myFilesRoleArn", "myFilesBucket"):
        off = {k: v for k, v in CONFIG.items() if k != key}
        assert ToolManager().get_my_files_tools("u-1", off) == []


def test_write_then_read_back_and_replace_only_when_asked(s3):
    tools = by_name("u-1")
    tools["write_my_file"]("notes.md", "first")
    assert "not replaced" in tools["write_my_file"]("notes.md", "second")
    assert tools["read_my_file"]("notes.md") == "first"
    tools["write_my_file"]("notes.md", "second", replace=True)
    assert s3.objects == {"users/u-1/files/notes.md": b"second"}


def test_another_users_file_is_not_read(s3):
    s3.objects["users/u-2/files/secret.txt"] = b"secret"
    assert "no file named" in by_name("u-1")["read_my_file"]("../../u-2/files/secret.txt")


def test_sandbox_tools_only_with_a_code_interpreter_and_a_verified_caller():
    assert ToolManager().get_my_files_sandbox_tools("u-1", CONFIG, None) == []
    assert ToolManager().get_my_files_sandbox_tools(None, CONFIG, object()) == []


def test_a_file_goes_into_the_sandbox_and_a_result_comes_back(s3, monkeypatch):
    s3.objects["users/u-1/files/project/sales.csv"] = b"a,b\n1,2\n"
    put = {}
    monkeypatch.setattr(tools_module.sandbox, "put_attachments", lambda ci, files: put.update(files) or [f"/tmp/ws/{n}" for n in files])
    monkeypatch.setattr(tools_module.sandbox, "read_file", lambda ci, path: b"total\n3\n" if path == "/tmp/ws/total.csv" else None)
    tools = {t.tool_name: t for t in ToolManager().get_my_files_sandbox_tools("u-1", CONFIG, object())}

    assert "/tmp/ws/sales.csv" in tools["open_my_file_in_code_interpreter"]("project/sales.csv")
    assert put == {"sales.csv": b"a,b\n1,2\n"}

    tools["save_code_interpreter_file_to_my_files"]("/tmp/ws/total.csv", "project/total.csv")
    assert s3.objects["users/u-1/files/project/total.csv"] == b"total\n3\n"
    # An existing file is kept unless the agent asks to replace it
    assert "not replaced" in tools["save_code_interpreter_file_to_my_files"]("/tmp/ws/total.csv", "project/sales.csv")
    assert "no file at" in tools["save_code_interpreter_file_to_my_files"]("/tmp/ws/missing.csv", "x.csv")


def test_the_session_policy_allows_only_the_users_prefix():
    from src.user_files import my_files_session_policy

    policy = my_files_session_policy("bucket", "u-1")
    objects, listing = policy["Statement"]
    assert objects["Resource"] == "arn:aws:s3:::bucket/users/u-1/files/*"
    assert listing["Condition"] == {"StringLike": {"s3:prefix": "users/u-1/files/*"}}


def test_the_tools_use_credentials_scoped_to_the_caller(monkeypatch):
    import json

    from src import user_files

    calls = {}

    class FakeSts:
        def assume_role(self, **kwargs):
            calls.update(kwargs)
            return {"Credentials": {"AccessKeyId": "a", "SecretAccessKey": "s", "SessionToken": "t"}}

    def fake_client(service, **kwargs):
        if service == "sts":
            calls["sts_kwargs"] = kwargs
            return FakeSts()
        calls["s3_kwargs"] = kwargs
        return FakeS3()

    monkeypatch.setattr(user_files.boto3, "client", fake_client)
    tools = {t.tool_name: t for t in ToolManager().get_my_files_tools("u-1", CONFIG)}
    tools["write_my_file"]("notes.md", "hi")

    assert calls["RoleArn"] == "arn:aws:iam::1:role/my-files"
    # The regional STS endpoint, which a closed network can reach
    assert calls["sts_kwargs"]["endpoint_url"] == "https://sts.ap-northeast-1.amazonaws.com"
    assert json.loads(calls["Policy"])["Statement"][0]["Resource"] == "arn:aws:s3:::bucket/users/u-1/files/*"
    assert calls["s3_kwargs"]["aws_session_token"] == "t"


def test_a_failed_check_does_not_write_over_a_file(s3, monkeypatch):
    s3.objects["users/u-1/files/notes.md"] = b"keep"

    def denied(Bucket, Key):
        raise ClientError({"Error": {"Code": "403"}}, "HeadObject")

    monkeypatch.setattr(s3, "head_object", denied)
    with pytest.raises(ClientError):
        by_name("u-1")["write_my_file"]("notes.md", "over")
    assert s3.objects["users/u-1/files/notes.md"] == b"keep"


class Sized:
    """A stored object of a given size, without holding its bytes."""

    def __init__(self, size):
        self.size = size

    def __len__(self):
        return self.size


def test_an_agent_write_counts_against_the_limits(s3):
    # 1 MB a file, 1 GB altogether, set by the deployment
    config = {**CONFIG, "myFilesMaxFileSizeMB": 1, "myFilesMaxTotalSizeGB": 1}
    tools = {t.tool_name: t for t in ToolManager().get_my_files_tools("u-1", config)}

    assert "over the limit" in tools["write_my_file"]("big.txt", "x" * (1024 * 1024 + 1))
    assert "users/u-1/files/big.txt" not in s3.objects

    # Another user's files do not count; the caller's own do
    s3.objects["users/u-2/files/huge.bin"] = b"x" * 10
    s3.objects["users/u-1/files/old.bin"] = Sized(1024 * 1024 * 1024 - 5)
    assert "altogether" in tools["write_my_file"]("notes.md", "0123456789")
    # Replacing a file does not count the file it replaces
    assert "Saved" in tools["write_my_file"]("old.bin", "small", replace=True)
