# Security Policy

## Supported Version

Only the latest version on the default branch is actively supported.

## Reporting a Vulnerability

Please do not open public issues for security vulnerabilities.

Instead:

1. Contact the maintainers privately.
2. Include clear reproduction steps, impact, and any proof of concept.
3. Avoid sharing real user data, production credentials, or sensitive recordings.

We will aim to acknowledge reports promptly, reproduce the issue, and work toward a fix before
public disclosure.

## Scope Notes

TraceDrop deals with browser recordings, runtime logs, network artifacts, and screenshots.
Please report issues involving:

- redaction bypasses
- leakage of sensitive headers, bodies, or query params
- unintended remote/network behavior in Stage 1
- permission escalation
- insecure artifact storage or export behavior
