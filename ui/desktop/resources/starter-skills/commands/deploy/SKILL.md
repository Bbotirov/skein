---
name: skein-deploy
description: "Deploy the project to its configured target and confirm the live URL with a real request. Use for /deploy."
metadata:
  trigger: /deploy
  pack: commands
---

# /deploy

1. Find the deploy target and its config (render.yaml, Dockerfile, vercel.json, workflows, README).
2. Check prerequisites: build passes, required env vars exist (never print secret values).
3. Ask the user to confirm, then run the deploy command or trigger.
4. Poll until the deploy finishes; then request the live URL and check the response.
5. Report the URL, status code and anything that failed.
