# Audit report for Ana Silva

## @we-the-rebel-alliance/harbour-plugin 0.0.0

Manifest: sha256:999aa51f7beb68a522a110e31e0019ed9ba209a38badba70f7d27cafe4b2e521
Access: read-only

### Methods

| Method | Class | Declared effect | Access |
| --- | --- | --- | --- |
| status | read | none | runs |
| probe | read | none | runs |
| events_list | read | none | runs |
| read_note | read | none | runs |
| list_spaces | read | none | runs |

### What it may read

| Source | Method | Operations | Accounts | Private | Cost | Grant |
| --- | --- | --- | --- | --- | --- | --- |
| harbour.notes | events_list | harbour.users.get, harbour.notes.list, harbour.notes.get | optional | yes | free | notes on work, scope {"spaces":["space-research"]}, granted 2026-11-20T10:00:00.000Z by Ana Silva (disabled) |

### What it may do

No actions.

## @we-the-rebel-alliance/trellis-plugin 0.0.0

Manifest: sha256:dba1a9a05bf10ab3a37cc6e75a800d24c289d77c226745cb6e0f32d01ba2ee9c
Access: ask-changes

### Methods

| Method | Class | Declared effect | Access |
| --- | --- | --- | --- |
| status | read | none | runs |
| probe | read | none | runs |
| events_list | read | none | runs |
| read_thread | read | none | runs |
| list_channels | read | none | runs |
| channels_overview | read | none | runs |
| mcp:* | read | none | runs |

### What it may read

| Source | Method | Operations | Accounts | Private | Cost | Grant |
| --- | --- | --- | --- | --- | --- | --- |
| trellis.messages | events_list | trellis.users.get, messages_search, messages_read | optional | yes | free | digest on personal, scope {"channels":["C-RESEARCH"]}, granted 2026-11-20T10:05:00.000Z by Ana Silva (stale) |
| trellis.channels | channels_overview | trellis.channels.list | optional | yes | free | no grant |

### What it may do

No actions.

## @we-the-rebel-alliance/glyph-plugin 0.0.0

Manifest: sha256:bca61a13f6c406810e74f8647f7cd697f2c4d9729a4acafce422cb98e049424e
Access: all

### Methods

| Method | Class | Declared effect | Access |
| --- | --- | --- | --- |
| status | read | none | runs |
| word_count | read | none | runs |
| read_note | read | none | runs |
| plan_write_note | read | none | runs |
| write_note | write | none | runs |

### What it may read

No sources.

### What it may do

No actions.

## Problems

- **problem:** the plugin "ghost" is not installed. notes on work, scope {}, granted 2026-11-20T10:10:00.000Z by Ana Silva
