"""Puts space/ on Hugging Face, on free ZeroGPU hardware and nothing else.

    HF_TOKEN=hf_... python tools/space/deploy.py

It never asks for paid hardware. If ZeroGPU is refused it stops and says why.
"""

import os
import sys
import time
from pathlib import Path

from huggingface_hub import HfApi
from huggingface_hub.errors import HfHubHTTPError

FREE = "zero-a10g"  # Hugging Face's name for ZeroGPU, whatever the card inside
FOLDER = Path(__file__).parents[2] / "space"



def explain(kind, error, _trace):
    """Say what went wrong on the GitHub run's own page, not only in its log."""
    text = f"{kind.__name__}: {error}" if kind else str(error)
    print(text, file=sys.stderr)
    if os.environ.get("GITHUB_ACTIONS"):
        print("::error title=Not deployed::" + text.replace("%", "%25").replace("\r", "").replace("\n", "%0A"), flush=True)


def stop(text: str):
    explain(None, text, None)
    sys.exit(1)


sys.excepthook = explain

api = HfApi(token=os.environ["HF_TOKEN"].strip())
try:
    me = api.whoami()
except HfHubHTTPError as error:
    stop(f"Hugging Face did not accept the token. Create a new one of type Write and replace the HF_TOKEN secret.\n{error}")
owner = me["name"]
access = me.get("auth", {}).get("accessToken", {})
print(f"Signed in as {owner}, token type {access.get('role')}")
if access.get("role") == "read":
    stop("The token can only read. Create one of type Write and replace the HF_TOKEN secret.")
space = f"{owner}/{os.environ.get('SPACE_NAME') or 'papi-ai-counterpart'}"

try:
    if not api.repo_exists(space, repo_type="space"):
        api.create_repo(space, repo_type="space", space_sdk="gradio", space_hardware=FREE)
        print(f"Created {space}")
    hardware = api.get_space_runtime(space)
    wanted = hardware.requested_hardware or hardware.hardware
    if wanted != FREE:
        api.request_space_hardware(space, FREE)
        print(f"Hardware was {wanted}, asked for ZeroGPU")
except HfHubHTTPError as error:
    stop(
        f"Hugging Face refused the free ZeroGPU Space:\n{error}\n\n"
        "A free account needs a verified email, must be over 30 days old, and can hold two ZeroGPU Spaces. "
        "The token needs permission to write to Spaces. Nothing paid was requested."
    )

api.upload_folder(repo_id=space, repo_type="space", folder_path=FOLDER, ignore_patterns=["**/__pycache__/**"], delete_patterns=["**"], commit_message="Deploy from GitHub")
print(f"Uploaded to https://huggingface.co/spaces/{space}")

stage = ""
for _ in range(120):
    runtime = api.get_space_runtime(space)
    if runtime.stage != stage:
        stage = runtime.stage
        print(f"  {stage}", flush=True)
    if stage == "RUNNING" or stage.endswith("ERROR") or stage in ("PAUSED", "STOPPED"):
        break
    time.sleep(10)
if stage != "RUNNING":
    stop(f"The Space did not start: {stage}. Its log is at https://huggingface.co/spaces/{space}?logs=container")
if runtime.hardware != FREE:
    stop(f"The Space is on {runtime.hardware}, not ZeroGPU. Check its Settings page.")

url = f"https://{space.replace('/', '-').replace('_', '-').replace('.', '-').lower()}.hf.space"
if os.environ.get("GITHUB_OUTPUT"):
    with open(os.environ["GITHUB_OUTPUT"], "a", encoding="utf-8") as out:
        out.write(f"url={url}\nspace={space}\n")
print(f"Running: {space}\n{url}")
