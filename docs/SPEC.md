# dontCrash Product Specification

## Purpose and scope

dontCrash is a question-answering assistant for Indian vehicle safety and related consumer/regulatory information. It answers from a database of frequently requested information and retrieves from a bounded set of official Indian sources when the database does not adequately answer the question or the user asks for current status.

The two user roles are **Consumer** and **Producer**. They use the same core workflow. Consumers ask about insurance policies, basic rules, accident statistics, and vehicle safety. Producers ask about government regulations and accident statistics. Journalists, insurers, safety researchers, and lawyers are examples of users, not separate workflows.

Coverage includes autonomous and driver-assist crashes, recalls, complaints, and investigations when adequate information is available in the approved sources. All events and sources must be Indian; manufacturers operating in India are relevant. The assistant does not claim complete coverage when official data is unavailable.

## Goals

1. Give users accurate, evidence-backed answers about in-scope Indian topics.
2. Prefer existing database information for common questions and retrieve new information from approved sources when needed.
3. Cite the original source for every material factual claim, including claims answered from database records.
4. Keep the agent, authentication, and demo infrastructure simple while preserving accuracy and robust behavior when sources are unavailable or malformed.
5. Persist each user’s questions and conversations.
6. Keep the agent model-provider agnostic while using small, basic project components; avoid bulky infrastructure and dedicated scraper platforms.

## Non-goals

- Non-Indian content, sources, or events.
- Different product workflows or tenant workspaces for Consumers and Producers.
- Payments, subscriptions, and paid usage tiers.
- Unrestricted internet search, sources outside the source register, or news/media as evidence.
- Submitting complaints, claims, or regulatory filings on behalf of users.
- Individualized legal, insurance, or vehicle-safety advice or automated decisions.
- Production-scale availability, capacity, or latency guarantees.
- Observability dashboards, tracing, and monitoring systems.

## Approved source register

Search only relevant pages and documents from this register. The domain is not blanket approval to crawl unrelated content. The source registry records the publisher, allowed URL scope, topic, and last review date.

| Topic | Source set | Usage |
|---|---|---|
| Central motor vehicle law, rules, and notices | MoRTH: `morth.gov.in`, `morth.nic.in`; Gazette of India: `egazette.gov.in`; India Code: `indiacode.nic.in` | Prefer the legal text, Gazette notification, or responsible Ministry notice. |
| National road accident statistics | MoRTH reports and MoRTH-published datasets on `data.gov.in` | State the reporting period. A recently accessed page does not make old data current. |
| Official policy explanations and parliamentary answers | `sansad.in`, `pib.gov.in` | Cite the issuing body and date. Prefer underlying legislation or datasets for controlling legal text and statistics. |
| Vehicle recalls in India | MoRTH recall notices; SIAM voluntary recall dataset at `siam.in` | SIAM is the publisher of the voluntary recall dataset, not a government authority. Do not present a voluntary recall as a government order. |
| Insurance rules and policy information | IRDAI: `irdai.gov.in`; IRDAI policyholder portal: `policyholder.gov.in` | Use IRDAI for rules and consumer guidance. The initial demo does not crawl individual insurer sites for policy documents. |
| Crime-related road incidents | National Crime Records Bureau: `ncrb.gov.in` and NCRB-published datasets on `data.gov.in` | Use aggregate official publications where available; do not infer that an accident involved a crime. |

State/UT sites, individual manufacturer sites, and individual insurer sites are excluded from live retrieval in the initial demo. Their data can be added only through a later reviewed source-register update. This keeps the search set bounded and avoids presenting unsupported coverage as complete.

## Retrieval and freshness behavior

1. Search the database first. If relevant records adequately answer the question and have original-source provenance, answer from them and cite their original sources.
2. Retrieve from the source register if the database lacks relevant information, does not adequately answer the question, has no original-source provenance, or the user asks for current status.
3. “Latest” means the newest relevant official publication or record available from an approved source at lookup time. It does not imply that the published data describes the current day. Show publication date, data period, and retrieval date when available.
4. Cache source lookups for at most 24 hours. Refresh a lookup older than 24 hours for a current-status question. For static laws and historical reports, identify the version/publication date and applicable data period.
5. If an approved source cannot be reached, answer only from adequately sourced database content and disclose that the live check was unavailable. Never silently substitute an unapproved source.
6. Use direct retrieval from relevant registered pages/documents with a basic HTTP client and lightweight format handling. Do not use search-result snippets as evidence, retrieve unrelated pages, or depend on a dedicated scraper platform.
7. Keep model calls behind a small provider-neutral interface. Configure Gemini for the demo, but do not tie retrieval, prompts, answer validation, or conversation behavior to Gemini-specific features. Do not add autonomous multi-agent planning.
8. On a transient source request or parse failure, retry once with a short timeout. If it still fails, follow step 5 and return only sourced database information with a clear limitation.

## User stories and acceptance criteria

### Consumer

As a Consumer in India, I want answers about insurance rules, basic rules, accident statistics, and vehicle safety information, with evidence I can check.

- **Given** the database contains an adequate record with original provenance, **when** I ask a covered question, **then** the assistant answers from that record and cites the original source.
- **Given** the database does not adequately cover my question, **when** the assistant retrieves an answer, **then** it searches only relevant registered sources, cites the original source, and records provenance for information added to the database.
- **Given** I ask for current status and the source cache is more than 24 hours old, **when** the assistant answers, **then** it checks the approved source again and identifies the newest publication/record it found and its date.
- **Given** no approved source supports a factual claim, **when** the assistant answers, **then** it says it could not verify that information and does not state the claim as fact.

### Producer

As a Producer in India, I want answers about government regulations and accident statistics so I can understand the Indian regulatory and safety context.

- **Given** I ask about a regulation, **when** the assistant answers, **then** it cites the official text or responsible government publication and gives its effective or publication date when available.
- **Given** I ask for accident statistics, **when** the assistant answers, **then** it cites the official report or dataset and states the period represented by the data.
- **Given** the database does not adequately cover my question, **when** the assistant retrieves information, **then** it uses the same approved sources, freshness rules, and citation behavior as the Consumer workflow.

### Persistent conversations

- **Given** an authenticated user asks a question, **when** the answer is produced, **then** the question and answer are saved in that user’s conversation history.
- **Given** a user returns in a later session, **when** they open their history, **then** their previously saved conversations remain available to them.
- **Given** one user requests conversation history, **when** the system returns it, **then** it contains only that user’s conversations.

## Functional requirements

- **FR-1 — Roles:** Support Consumer and Producer roles with one question-answer workflow.
- **FR-2 — India scope:** Restrict answers and sources to Indian content, including events in India and manufacturers operating in India.
- **FR-3 — Database first:** Search the database before live retrieval; use database results when they adequately answer the question and retain original-source provenance.
- **FR-4 — Web retrieval:** For missing, inadequate, unprovenanced, or explicitly current information, retrieve only from the approved source register.
- **FR-5 — Source control:** Enforce the source register and its topic/URL scope. Search-result snippets are not evidence.
- **FR-6 — Provenance:** Store the original publisher, source URL/document/record reference, retrieval date, and available publication/data date for each item used as answer evidence.
- **FR-7 — Citations:** Cite the original source for every material factual claim. A database record is not a substitute for its original source.
- **FR-8 — Dates:** Distinguish publication date, data period, and retrieval date when available. Use “latest” according to the freshness policy above.
- **FR-9 — Evidence limits:** Do not invent missing facts. State when evidence is insufficient or an approved live source is unavailable.
- **FR-10 — Conflicting sources:** Cite and describe material disagreements between approved sources. Prefer a legally controlling or clearly superseding source where one exists; otherwise leave the disagreement visible.
- **FR-11 — Retrieval resilience:** Retry a transient source request or parse failure once. If retrieval still fails, do not generate claims from the failed or partial response; use adequately sourced database content and disclose the limitation.
- **FR-12 — Conversation persistence:** Persist each user’s questions and answers in that user’s history.
- **FR-13 — Knowledge replacement:** Keep database information until replaced by newer information. Keep version and provenance history so answers can be traced to the source version used.
- **FR-14 — Unsupported scope:** Explain when a question is outside India scope or lacks adequate coverage in the approved source set; do not fill the gap from unapproved sources.
- **FR-15 — Payments:** Do not require or process payments in the demo.
- **FR-16 — Model independence:** Route answer generation through a small provider-neutral model interface. Gemini is the configured demo provider; model-specific API details shall remain inside its adapter. Keep the interface simple and do not implement multi-provider orchestration for the demo.
- **FR-17 — Simple components:** Use basic direct HTTP/database/format-handling components. Do not introduce AWS services or hosted scraper platforms for the demo.

## Non-functional requirements

These are demo targets rather than production service commitments.

| ID | Requirement |
|---|---|
| NFR-1 — Latency | p95 response time ≤ 15 seconds for database answers and ≤ 30 seconds when approved-source retrieval is needed, measured across 100 representative requests. |
| NFR-2 — Load | Support 1 request per second sustained, bursts of 5 requests per second for up to 60 seconds, and 10 concurrent users on one demo instance. |
| NFR-3 — Availability | Target 95% availability during scheduled demo use; no production uptime SLA. |
| NFR-4 — Recovery | Daily database backup; RPO ≤ 24 hours; RTO ≤ 1 business day. A documented manual restore is sufficient. |
| NFR-5 — Authentication | Use email/password login and server-side sessions. Store passwords with an adaptive password hash. No social login or enterprise SSO. |
| NFR-6 — User access | One tenant shared by both roles. Users may access only their own conversations. No organization-level tenant administration is required. |
| NFR-7 — Transport and secrets | Use HTTPS/TLS 1.2 or later outside localhost. Keep credentials and API keys out of source control and logs. |
| NFR-8 — Rate limits | Limit question submissions to 10 per user per minute and 100 per user per hour. Limit login attempts to 5 per account per 15 minutes. |
| NFR-9 — Citation quality | Every material factual claim must point to an original source. A citation that cannot be opened must identify the official document clearly enough to locate it. |
| NFR-10 — Source enforcement | Reject evidence from outside the registered source set. |
| NFR-11 — Persistence | Persist conversations per user. Retain database knowledge until it is replaced with newer information and retain provenance/version history. |
| NFR-12 — Model and dependencies | Keep the model provider replaceable through a provider-neutral interface. Use Gemini for the demo configuration. Avoid dedicated scraper platforms and bulky production infrastructure. |

## Conceptual data entities and relationships

- **User** has a Consumer or Producer role and owns conversations.
- **Conversation** belongs to one User and contains ordered questions and answers.
- **Question** belongs to one Conversation and has one corresponding Answer.
- **Answer** contains text and references one or more citations.
- **Source** is an approved publisher and permitted URL scope in the source register.
- **SourceRecord** represents a document/data item from a Source and stores its original reference, available publication/data date, retrieval time, and version identifier.
- **Citation** links an answer claim to a SourceRecord and resolves to the original source.
- **KnowledgeItem** represents frequently requested information in the database and points to one or more SourceRecords. Newer versions replace the active version while preserving provenance history.

One User may own many Conversations; each Conversation contains many Questions; each Question has one Answer; an Answer may have several Citations; each SourceRecord belongs to one Source; a KnowledgeItem may have successive versions and multiple supporting SourceRecords.

## Decisions and source basis

Specific product choices that resolve gaps in the source notes are recorded in [DECISIONS.md](DECISIONS.md). The requirements basis is `docs/requirements.md`; role, source, database-first, robustness, model-independence, and demo-constraint clarifications are in that file’s notes. The meaning of “as well as” and original-source citations is in `docs/mylingo.md`.

