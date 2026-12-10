# Security policy

## Reporting a vulnerability

Please report privately through GitHub Security Advisories: on the repository
page choose **Security > Report a vulnerability**. Do not open a public issue
for a security problem. Include what you found, how to reproduce it and the
impact. You will get an acknowledgement as soon as the maintainer can, and
credit in the fix if you want it.

SIRUS is early software with no stable release yet; only the latest `main` is
supported.

## Scope

In scope: the permission layer (command classification, path confinement,
approvals), sandbox and browser isolation, handling of untrusted web or file
content (prompt injection reaching tools), the local app server and its
authentication token, the MCP server, secret handling, and the computer-use
grants.

Out of scope: weaknesses in the models themselves, in Ollama or other
third-party software, and issues that need an already-compromised machine or
account.

## Threat model

SIRUS runs locally and has no cloud service of its own. The core server listens
on loopback only and requires a per-run token. The main risks are a model (or
content a model reads) being tricked into acting, so permissions are enforced
in code, tool paths are confined to project folders, risky commands are
blocked, and web and file content is treated as data. Network use is limited to
web search and page reading; see the Privacy section of the
[README](README.md).
