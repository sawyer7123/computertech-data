# Qodo Review (January 2027): AI Code Review, Pricing and What's New in Qodo 3.6

This review replaces our February 2026 Qodo 2.1 article and covers changes through Qodo 3.6 (December 27, 2026).

## Quick answer

Qodo is a code review and quality governance platform for engineering teams, not a code-generation IDE assistant. Pro Team starts at $30/month for 2,000 pooled credits (~19 pull request reviews at Qodo's ~$1.55 average) with no per-seat fee; Enterprise adds custom pricing for on-premises, air-gapped, and Gerrit environments. It may fit multi-repository teams seeking shared rules and usage-based billing. Caveats: no permanent free tier for new sign-ups, the IDE plugin retirement applied across all deployments including on-premises, several 3.x features remain in beta or research preview, and ComputerTech has not tested Qodo 3.x.

## What Qodo is in 2027

Qodo (formerly CodiumAI) was founded in 2022, is led by CEO Itamar Friedman, and reports $120 million in funding (including a $70 million Series B in March 2026, reiterated November 18, 2026). Previously, Qodo offered IDE testing tools and its legacy open-source `pr-agent` project (now community-maintained).

Unlike tools in our [[/best-ai-coding-assistants/|best AI coding assistants]] guide, such as [[/cursor-review/|Cursor]], [[/windsurf-review/|Windsurf]], [[/augment-code-review/|Augment Code]], or [[/kilo-code-review-2026/|Kilo Code]], Qodo is not a primary code generator. It reviews pull requests and suggests fixes. Qodo says its default Auto mode can skip trivial changes and save its deeper multi-agent checks for higher-risk PRs, and its separate PR Triage feature helps order the review queue. Through Agentic Toolbox, Qodo says external agents can retrieve team rules, though application depends on each agent's setup.

This is a research-based review of Qodo's published pricing, product documentation, release notes, security information and available third-party benchmarks. ComputerTech has not conducted hands-on testing of Qodo 3.x. Product capabilities and performance claims are attributed to their sources. We have not assigned a numerical review score.

## What changed since our Qodo 2.1 review

Milestones from Qodo's changelog and announcements between February and December 2026:

| Date | Version | Key changes |
| --- | --- | --- |
| Feb 17, 2026 | 2.1 | Rules System beta (GitHub single- and multi-tenant), Rules Discovery, Rules Expert, rule enforcement, analytics. |
| Jun 16, 2026 | 2.4 | Cross-Repo Code Review (beta), Rule Miner, Skill Review Standards, context retrieval and PR-history memory (announced Jun 23; article Jul 2). |
| Aug 16, 2026 | 2.8 | Agentic Toolbox (beta), Advanced Git Configurations (announced Aug 24), on-prem Gerrit support. |
| Sep 15, 2026 | 2.10 | Software Map (beta), org-wide cross-repo discovery. |
| Oct 1, 2026 | 3.0 | PR Triage (research preview), guideline imports alongside Rule Miner, onboarding, analytics dashboard; promoted Agentic Toolbox and Software Map. |
| Oct 15, 2026 | 3.1 | Automatic rule deactivation, Cmd/Ctrl+K settings search; analytics GA confirmed in October update. |
| Oct 30, 2026 | Deprecation | Retired Qodo Gen IDE plugins (VS Code, JetBrains, Visual Studio Professional) across all deployments including on-prem and air-gapped. |
| Nov 2, 2026 | 3.2 | Optional enterprise GHES/GitLab repo access filtering; configurable fix-loop optimization. |
| Nov 17, 2026 | 3.3 | Merge Risk assessment, PR Triage beta, Auto Approval Workflows, Agent Session Review (research preview); announced Nov 18. |
| Nov 29, 2026 | 3.4 | Read-only Asana integration (announced Dec 1), separate rules/skills management, display controls. |
| Dec 13, 2026 | 3.5 | Analytics Velocity page, expanded account management, rule-import branch selection, updated PR commands. |
| Dec 27, 2026 | 3.6 | Git-managed approval workflows (beta), configurable coding-agent bot handling, `/qodo-all`, added customization. |

## Key features

Qodo's website navigation lists six components: Multi Agent Code Review, Wisdom Base, Rules & Skills Lifecycle, Cross Repo Review, Software Map, and Agentic Toolbox. Its 3.0 post frames updates around workflows: triage, standards, mapping, analytics, and onboarding.

### Multi-agent PR review, context, and benchmarks

Multi Agent Code Review analyzes PRs and proposes fixes. Version 2.4 added fetch-on-demand context and PR-history memory beyond the diff; Cross-Repo Code Review (beta) checks linked repos. Version 3.2 added configurable fix-loop optimization (default on) for what Qodo calls repeated review of unchanged code, applying under specific fix-commit conditions with a recall trade-off Qodo acknowledges. Version 3.6 added configurable coding-agent bot handling and `/qodo-all`.

Qodo has published several evaluations of its code-review accuracy. In February 2026, Qodo published a benchmark built from 100 merged open-source pull requests with 580 ground-truth issues (most of them added on purpose for the test), and reported a 60.1% F1 score with the highest recall among the tools it compared. Third-party results are also available through Martian's Code Review Bench. In December 2026, Qodo published its own evaluation using GitHub's ReviewBench dataset. These evaluations use different methodologies and configurations. ComputerTech has not independently tested Qodo 3.x.

Precision is the share of flagged issues that turn out to be valid; a gain in precision is not the same as an equal percentage drop in false positives. Qodo's 3.0 post added no new benchmarks; its December 8 ReviewBench test ran locally on 219 PRs outside the official leaderboard under default and benchmark-specific settings.

### Rules and Skills Lifecycle

Automated review can produce noisy suggestions without clear standards. Qodo pairs Rules Discovery (proposing rules from codebases and PR feedback) with Rules Expert (flagging conflicting, duplicate, or outdated rules) and Skill Review Standards, treating guideline imports and Rule Miner discovery as complementary. Versions 3.4 and 3.5 added separate rules/skills management and import branch selection. In 3.1, automatic rule deactivation evaluates 90 days of merged PRs (minimum 10 findings and 10 scored outcomes), deactivating unlocked rules below a 20% fix rate and reactivating at 35% or above.

### PR Triage, approval workflows, and Agent Session Review

PR Triage moved from 3.0 research preview to 3.3 beta across GitHub, GitLab, Bitbucket, Azure DevOps, and (per Qodo's 3.0 post) Enterprise Gerrit. Qodo says it stacks related PRs, estimates blast radius and difficulty, tracks wait times, orders reviews on a board, and drafts briefs for [[/claude-code-review/|Claude Code]] or [[/openai-codex-app-review/|Codex]]. Version 3.3 also added Merge Risk.

Auto Approval Workflows (3.3, announced November 18) sets guardrails for low-risk PRs; Qodo's announcement and guide say beta while the 3.3 changelog says research preview, and 3.6 added Git-managed approval workflows (beta). Agent Session Review (research preview, 3.3) is described by Qodo as a guided assessment of related PRs, changes, decisions, findings, and risks packaged together. ComputerTech recommends careful evaluation before production use.

### Context maps and Agentic Toolbox

Qodo says Software Map (beta in 2.10) shows how repositories and services connect, and that Internal Component Map (announced December 17, 2026) documents structure inside a single repository. With Wisdom Base, Qodo positions them as shared context layers.

On October 30, 2026, Qodo retired its Qodo Gen IDE plugins (VS Code, JetBrains, Visual Studio Professional) across all plans and deployments, including single-tenant, multi-tenant, on-premises, and air-gapped. Qodo directs developers to Agentic Toolbox (beta in 2.8, marketplace availability generally available in 2.9 on September 7; the Get Rules skill is still a research preview), which exposes rules via an optional Get Rules skill using plugins for [[/claude-code-review/|Claude Code]] and [[/openai-codex-app-review/|Codex]], a Kiro Power for Kiro, and MCP for [[/cursor-review/|Cursor]].

### Analytics, settings, integrations, and enterprise deployment

Analytics reached GA in 3.1 (tracking findings raised, accepted, and acceptance rates) and gained Analytics Velocity in 3.5. Settings and authorization features include Advanced Git Configurations (2.8), Cmd/Ctrl+K settings search (3.1), and optional Enterprise GHES/GitLab repo access filtering (3.2). External integrations include read-only Asana (shipped November 29 in 3.4, announced December 1).

Qodo supports GitHub, GitLab, Bitbucket, Azure DevOps, and Enterprise Gerrit. Enterprise adds single-tenant, on-premises, and air-gapped hosting, BYOK, audit logs, SLAs, and self-hosted models (such as NVIDIA Nemotron) via a model gateway. Qodo's trust center (`trust.qodo.ai`) lists SOC 2 without the type, while its Enterprise page states SOC 2 Type II.

## Qodo pricing (January 2027)

Qodo's public pricing no longer offers its former permanent free tier or per-seat Teams tier to new customers.

| Plan | Price | Included usage | Key terms |
| --- | --- | --- | --- |
| Free Trial | $0 (14 days) | Unlimited on pricing page; 100 reviews/workspace/day in billing docs | No card required; daily limit resets 00:00 UTC per billing docs. |
| Pro Team | $30/month | 2,000 pooled credits (~19 reviews) | Unlimited users/repos, no seat fee, $0.015/credit overage to cap, expires each billing cycle. |
| Open Source | $0 | Eligible public GitHub repos | Actively maintained; the repo, or another public repo in its organization, needs 200+ stars; Rules and PR History need paid access. |
| Enterprise | Custom | Custom volume | Single-tenant, on-prem/air-gapped, Gerrit, BYOK, self-hosted models, audit logs, SLA. |

Key billing notes: Qodo's pricing page advertises unlimited trial usage, while billing docs state 100 reviews per workspace per day (00:00 UTC reset) and dashboard docs also note daily limits. Reaching a Pro Team spend cap can pause reviews, and unused credits expire at the end of the monthly billing cycle (not necessarily the calendar month). No annual commitment is advertised, though Qodo's business terms include auto-renewal and a default 14-day cancellation notice clause.

Illustrative arithmetic using Qodo's stated ~$1.55 average (~103.33 credits/review; not observed bills, assuming a similar mix):

- **50 PR reviews/month:** ~$77.50
- **100 PR reviews/month:** ~$155
- **300 PR reviews/month:** ~$465
- **500 PR reviews/month:** ~$775

## Pros and cons

**Pros**
- Pooled non-seat pricing may suit teams with many occasional contributors, depending on volume.
- Broad Git support: GitHub, GitLab, Bitbucket, Azure DevOps, and Enterprise Gerrit.
- Rules lifecycle with discovery, conflict checks, Rule Miner, and fix-rate auto-deactivation.
- Enterprise options: single-tenant, on-premises, air-gapped, BYOK, and self-hosted models.
- Agentic Toolbox exposes team rules across external coding agents.

**Cons**
- No permanent free tier for new private teams; billing docs cap trials at 100 reviews/day.
- Variable credit spend expires each billing cycle, and spend caps can pause reviews.
- IDE plugin retirement applies across all deployments, including on-premises and air-gapped.
- Several 3.x features (Cross-Repo Review, PR Triage, Auto Approval, Agent Session Review) remain beta or preview.
- No ComputerTech hands-on testing, and published benchmarks use differing methodologies.

## Who Qodo is for (and who should skip it)

**Potential fit:**
- Multi-repo teams wanting centralized review rules across PRs and coding agents.
- Organizations needing on-premises, air-gapped, Gerrit, BYOK, or self-hosted models.
- Teams with many contributors relative to PR volume, where pooled billing may fit.

**May want to skip:**
- Solo developers or small private teams needing a permanent free reviewer.
- Developers seeking a primary code-generation editor.
- Finance teams requiring fixed per-seat billing without spend caps.
- Teams needing every headline feature generally available.

## Qodo vs CodeRabbit and other AI code review tools

- **CodeRabbit** advertises automated PR reviews, summaries, inline comments and workspace policies. Qodo's own selling points are pooled credit pricing without seat fees, PR Triage, and Enterprise options such as Gerrit and air-gapped self-hosting. Compare both on the same repository before choosing.
- **[[/github-copilot-review/|GitHub Copilot]] code review** integrates natively in GitHub (subject to eligibility, AI-credit usage, and potential Actions billing) and documents public-preview cross-repo context for related public repos. Qodo also works with GitLab, Bitbucket, Azure DevOps and, on Enterprise, Gerrit.
- **Greptile** emphasizes codebase indexing and repository-wide context. Qodo's answer to that is Cross-Repo Code Review and its Software Map.

Without hands-on comparison, choice depends on platform fit, Git host support, billing, accuracy, latency, false positives, security, and workflow compatibility.

## Bottom line

Across versions 3.0 to 3.6, Qodo's focus on PR review, rule governance, and agent workflows is clearer than in February 2026, paired with $30/month pooled pricing and enterprise self-hosting. Still, retiring all IDE plugins, ending the permanent free tier, variable spend with cap pauses, beta features, and no ComputerTech testing warrant caution. Test the 14-day card-free trial on an authorized repository and check the Billing page for credit use and the Analytics page for how many suggestions your team accepts before committing.

## FAQ

### Is Qodo free?

Not permanently for private repos. Qodo offers a 14-day card-free trial (pricing page says unlimited; billing docs state 100 reviews/workspace/day resetting at 00:00 UTC) and an Open Source program for eligible, actively maintained public GitHub repos where the repo, or another public repo in its organization, has 200+ stars (Rules and PR History need paid access).

### How much does Qodo cost?

Pro Team starts at $30/month for 2,000 pooled credits (~19 reviews at Qodo's ~$1.55 average), unlimited users/repos, $0.015/credit overage up to a spend cap (which can pause reviews), and credits expiring each billing cycle. No annual commitment is advertised; check business terms for renewal notice rules. Enterprise is custom.

### What happened to Qodo Gen?

On October 30, 2026, Qodo retired its Qodo Gen IDE plugins (VS Code, JetBrains, Visual Studio Professional) across all deployments, including on-premises and air-gapped, pointing users to Agentic Toolbox.

### Is Qodo the same as CodiumAI?

Yes. Qodo is the rebranded name of CodiumAI, founded in 2022 and led by CEO Itamar Friedman.

### Does Qodo write code?

Qodo focuses on review and governance, proposing PR fixes and drafting briefs for coding agents in PR Triage rather than replacing code generators.

### Which Git platforms does Qodo support?

GitHub, GitLab, Bitbucket, Azure DevOps, and Enterprise Gerrit, plus optional 3.2 GHES and GitLab repo access filtering.

### Is my code used for training?

Qodo says it does not use customer code to train its AI models. Its business terms allow certain customer-specific improvements and fine-tuning requested by the customer in writing. Qodo also advertises SOC 2 Type II and enterprise data-retention controls. Organizations handling sensitive code should confirm the applicable retention period, model-provider arrangements and contractual terms before installation.

## Sources

- [Qodo Pricing](https://www.qodo.ai/pricing/) and [Billing Documentation](https://docs.qodo.ai/pricing-and-usage)
- [Qodo Changelog](https://docs.qodo.ai/changelog)
- [Qodo IDE Plugin Retirement Guide](https://docs.qodo.ai/qodo-ide-plugin-deprecation)
- [Introducing Qodo 3.0](https://www.qodo.ai/blog/introducing-qodo-3.0/)
- [Auto Approval Workflows and Agent Session Review (Nov 18, 2026)](https://www.qodo.ai/blog/introducing-auto-approval-workflows-and-agent-session-review/)
- [Martian Code Review Bench](https://codereview.withmartian.com/)
- [Qodo benchmark methodology](https://www.qodo.ai/blog/how-we-built-a-real-world-benchmark-for-ai-code-review/) and [ReviewBench evaluation (Dec 2026)](https://www.qodo.ai/blog/how-much-should-a-code-reviewer-say-qodo-on-githubs-reviewbench/)
- [Qodo October 2026 update](https://www.qodo.ai/blog/latest-updates-to-qodo-october-2026/)
- [Qodo Open Source Program](https://docs.qodo.ai/open-source-program)
- [Qodo Trust Center](https://trust.qodo.ai/) and [Enterprise Security](https://www.qodo.ai/solutions/enterprise/)
- [Qodo Business Terms of Service](https://www.qodo.ai/business-terms-of-service/)

