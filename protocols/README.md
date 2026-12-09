# Shared protocols

Versioned contracts consumed by both Termove clients:

- [Session protocol v1](session-v1.md): SSH invocation, host-owned persistent terminals, discovery and explicit takeover. Android uses the interactive CLI over SSH; desktop additionally exposes discovery and creation through its own `wshrpc` API.

Desktop `wshrpc` remains owned by `apps/desktop`. Neither client requires a Termove account or cloud coordinator for cross-device sessions.
