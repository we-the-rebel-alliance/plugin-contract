# Telemetry Contract Golden Source

Copied by value from the authoritative Decision 0053 specification and telemetry contract, with zero cross-repository build or runtime dependencies:

- **Architecture specification:** `we-the-rebel-alliance/principles@cf5b907` (`architecture/telemetry.md`)
- **Decision record:** `we-the-rebel-alliance/principles@2a53cc7` (`decisions/0053-every-brick-meets-one-telemetry-contract-on-its-own.md`)
- **Contract schemas, rules, core catalogue and fixtures:** `we-the-rebel-alliance/telemetry@2f8cb6d` (`packages/contract/`)

## SHA-256 checksums

| File | SHA-256 |
|---|---|
| `catalogue/consent.v1.json` | `14c251cfce3919c4231658c6fba70cb69f694f018775549d9c22bb9f3b12d3f8` |
| `catalogue/core.v2.json` | `94962b06650fca80cc26966ce721a1e9afc9e8c220b3c1fefcec9701d4395977` |
| `fixtures/catalogue/v2/invalid/denied-metadata.json` | `9bd236a8b7a06a22e9ef7ddd64d1a9364b7f6038986e02963b5a782278db4517` |
| `fixtures/catalogue/v2/invalid/duplicate-pointer.json` | `7c85380f5f92500ae371ef0c4788857add355d2f77dab66678d331fd43c73688` |
| `fixtures/catalogue/v2/invalid/pseudonym-on-metadata.json` | `a052840a933d2fa70eae249cf63f9d49cffe48be2deb8d154889c2281124dc3a` |
| `fixtures/catalogue/v2/invalid/vendor-namespace.json` | `b5a6fa30a0174f904fb2fae255ef6067cafa3baf5e08d1d508e60ad31e145dbe` |
| `fixtures/catalogue/v2/invalid/wrong-namespace.json` | `6d170a34a13cc546ec8a3da3f4f0a56f9d17d80650159910cedbc9b6a3c491f0` |
| `fixtures/catalogue/v2/valid-brick.json` | `edfa03107fdd7340912addaf12d019bbaf1f6e3e46ad682d837fe8ff821a5f8a` |
| `fixtures/rules/collector-address.json` | `e49750c09c4cb989e3e2f70d1606219424585df715b340eecf127aa786a25d2f` |
| `fixtures/rules/reduced.json` | `593d8df698cd6eb77aceb0328a4efa54a497cbd0906b097eaa85ca6efcc972cd` |
| `fixtures/rules/scrub.json` | `081db76ee673f50e50d9330976b8c349c25e32a55e17a687b1a214890975155e` |
| `fixtures/sender/audit-chain.json` | `094ca768a54f3321661aea57b86a083937e834f062cf87b1a3c5507f52c61f80` |
| `fixtures/sender/cost-line.json` | `74d612b041cdfd91037c4ee26eb9e26325c41399b65333cf8fe2ad1af17deaed` |
| `fixtures/sender/events.json` | `d0ddfbddf7f129d68d169db3edd835cbca5fc4a585d28dce21c8a462290a08d1` |
| `fixtures/sender/refused-shapes.json` | `47ab5441480732d7ea377faff69d7cd9c6f71e43ffaa4f036ce3cca5e5ed62ef` |
| `fixtures/wire/content-field/expected-partition.txt` | `322e1390a6a73ec905e51b62f486e163849f5d7949c55a7cf74653575dfa4f3a` |
| `fixtures/wire/content-field/expected-row.json` | `922922304c330b11b87b1a38cf8fbe156f04b5cb25a378220f110248a506a09c` |
| `fixtures/wire/content-field/request.json` | `666c8a9bfd8f081dd4ab6bcec2a5445c137c3cd458f6b4dfba98772573af461f` |
| `fixtures/wire/host-agent/expected-partition.txt` | `322e1390a6a73ec905e51b62f486e163849f5d7949c55a7cf74653575dfa4f3a` |
| `fixtures/wire/host-agent/expected-row.json` | `d5c11969f3b7e3ff93586402ee6c919b56a35ca832de72131ba28079d667fdbd` |
| `fixtures/wire/host-agent/request.json` | `9ed45af03f111536f7dc2c11599c3361b702e77385e843b526841bd885887f91` |
| `fixtures/wire/host-cost-line/expected-partition.txt` | `2e86397fe8776761eea056e5d46041b2fd0ede0f83c274360954849513ae96f4` |
| `fixtures/wire/host-cost-line/expected-row.json` | `8ad782b098a7b10279a051a186ab1c5954c444981f2ed748d6b6ba3c38ee136e` |
| `fixtures/wire/host-cost-line/request.json` | `145e8c7823bb6eaf5d4ef68644bff11d2dd8152614575e532c44b504a1e44564` |
| `fixtures/wire/pseudonym.json` | `702abc5a2970f11ff6ca5dea552e3b3e3b9214bbd3bd69d42ba601c80d7a75bf` |
| `fixtures/wire/reject/bare-attributes/expected-error.json` | `011bca49d6e3978c9bc758b074492983e26a153eb85dcc3ecc208169756d4eb0` |
| `fixtures/wire/reject/bare-attributes/request.json` | `d727f41a940569c9e21a22d730ca671d23636117e13a1f0cbceab2b2a527e1df` |
| `fixtures/wire/reject/body-is-type/expected-error.json` | `517bd4dc58cf363fae5673bbd9f0804bf9a0e23c40d8893a7a69470a17337875` |
| `fixtures/wire/reject/body-is-type/request.json` | `792a31f90d05cd00e20e539c42892c7b9140a584fc55e1f02ed1d13291fb3740` |
| `fixtures/wire/reject/event-dot/expected-error.json` | `b48154b8a17e6830a2b297e1dda2b041e25743b083d91f432c5cba52b6e76df4` |
| `fixtures/wire/reject/event-dot/request.json` | `c6c30e149c4ac24286151f0b1dc0a6bc9ca35d6f81f0245cf702c730be3fbba3` |
| `fixtures/wire/reject/no-event-name/expected-error.json` | `da81b78879a86502edcfcc8a04d8fb1601b50a67c64d775a9f157c1a3490b065` |
| `fixtures/wire/reject/no-event-name/request.json` | `86106525db2584f58953baf9148dc1eb3723c5ec4190df548218f32eb6f99a34` |
| `fixtures/wire/reject/type-dot-v/expected-error.json` | `fbe769377a19eca2faeb8c14e901a750e7a5eb3d48602e29c2d902d6430cece4` |
| `fixtures/wire/reject/type-dot-v/request.json` | `88d8d2f588cf59741ad3bea3f2ade2b80e5288db87363ec9d4081d9c5fea7c07` |
| `fixtures/wire/service-cost-line/expected-partition.txt` | `aa786ea9f28acd34ffa715fdb7732fa48ea5b888fb22338eb0066f6a74286e54` |
| `fixtures/wire/service-cost-line/expected-row.json` | `fa074e5b71178cb5fa801aafcb7ee25e111c45c6ec9938ac0a4d6ab123b795df` |
| `fixtures/wire/service-cost-line/request.json` | `4beb2b3414265664d1d5b18a55bd2065b46458358a6019db04928dd0a2739fe4` |
| `fixtures/wire/service-no-host/expected-partition.txt` | `011935b91bb32f9ad3d5502df729006149ffe371cb8fbcc59d8996bad2a68b60` |
| `fixtures/wire/service-no-host/expected-row.json` | `32879e907da0b90592e8ccee66a75d9b3b909361ab83ee4f2c417d4832fb8788` |
| `fixtures/wire/service-no-host/request.json` | `13d478288f1edf7ebea836465e488d33b03a4598f01bc5ab00a75cce93f1630a` |
| `fixtures/wire/traceparent/expected-partition.txt` | `3beebe69ddc58e34047efe4ef76c49405a02a9bf55e961a52958ff416d22ef16` |
| `fixtures/wire/traceparent/expected-row.json` | `ebad202d6714ec107d2f53c7d71ae3d00d4f08a3865fc1294f3cda75315cfa34` |
| `fixtures/wire/traceparent/request.json` | `359dc7b24d64051468afdccfb9e1dab412a95fff21cb2dce2831393c503fb2af` |
| `rules/contract-rules.v1.json` | `acbbcff8e868d3cb66dc529fedc81299458b6463f8914f43c966ccfd593fa630` |
| `schemas/audit-record.v1.schema.json` | `6f0d2fb644535b95696a49d4b400ae27662205f37e8ce2189d5c5d618077456d` |
| `schemas/catalogue.v2.schema.json` | `fd7c6988f6dcbbb5a6f2f4e31c288361a27d4af3b0648631ec9ebe096ab5f882` |
| `schemas/cost-line.v2.schema.json` | `5997994089abe208707d6a7c23e167f7ced248284f9126153f6af28e5ac9f4c1` |
| `schemas/event-row.v2.schema.json` | `5a41ffc06aaa25d01f2aef9360138bc2560a6f8b772b831c284718ad6c4c1feb` |
| `schemas/rules.v1.schema.json` | `4ad3a48af6b87164e47155327540877a6bfe806e84178abb808e8dd797b0174f` |
