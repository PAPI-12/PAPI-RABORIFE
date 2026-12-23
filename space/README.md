---
title: Papi AI Counterpart
emoji: 🔥
colorFrom: yellow
colorTo: gray
sdk: gradio
sdk_version: 6.34.0
python_version: 3.12.12
app_file: app.py
pinned: false
license: other
short_description: Ask Papi Raborife's AI counterpart about his work
models:
  - Qwen/Qwen3-4B-Instruct-2507
---

# Papi's AI counterpart

The mind behind the conversation on Papi Raborife's portfolio. An open model,
[Qwen3-4B-Instruct-2507](https://huggingface.co/Qwen/Qwen3-4B-Instruct-2507)
(Apache 2.0), runs inside this Space on ZeroGPU. There are no outside AI
services and no API keys.

- `knowledge/` is everything it knows. Add a project by copying
  `knowledge/projects/_template.md`.
- `counterpart.py` is its character, its rules and the limits.
- `app.py` loads the model and answers.

It speaks for Papi's work, but it is not Papi, and it can be wrong. Messages are
not stored. This Space is public, so everything in it, including `knowledge/`,
can be read by anyone.

This folder is maintained in the portfolio's GitHub repository, under `space/`.
Edits made here are overwritten by the next deployment.
