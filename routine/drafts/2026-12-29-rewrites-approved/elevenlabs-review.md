SEARCH TITLE: ElevenLabs Review 2026: Pricing, Eleven v4, and Limits
META DESCRIPTION: Researched ElevenLabs review for December 2026: Eleven v4 models, credit pricing from $6/month, voice cloning rules, benchmarks, and alternatives.
H1: ElevenLabs Review 2026: Plans, Eleven v4 Models, and Pricing

*By ComputerTech Team | Updated December 27, 2026*

*Editorial note: This is a researched review. We have not tested ElevenLabs hands-on. Pricing, plan limits, model specifications, and benchmark figures below come from ElevenLabs' official pricing and documentation pages, Artificial Analysis leaderboards, competitor pricing pages, and release notes checked on December 27, 2026.*

ElevenLabs started in 2022 as a text-to-speech specialist and has expanded into a broad AI audio platform. It now bundles speech generation across 90+ languages, voice cloning, video dubbing, speech-to-text transcription, sound effects, AI music, and conversational voice agents under a shared credit pool.

That breadth matters more in late 2026 than it did two years ago. Independent benchmarks now show competing speech models trading blows with ElevenLabs on standalone text-to-speech. Paying for ElevenLabs makes the most sense when you want its whole audio suite, multi-track Studio workspace, or developer SDKs in one subscription. Paid tiers start at $6 per month, though credit billing gets expensive fast for high-volume narration or large apps.

## Quick Verdict

**Overall Research Rating: 4.5/5** *(Editorial rating carried over from our prior review, evaluated from vendor documentation and published benchmarks.)*

| Area | Documented Strength or Limitation |
| :--- | :--- |
| Voice Models | Eleven v4 and v4 Turbo rank near the top of Artificial Analysis's Provider Voice Arena |
| Platform Scope | Combines TTS, cloning, Studio, dubbing, Scribe STT, music, SFX, and voice agents |
| Voice Cloning | Instant cloning (permission required) and Professional cloning (Voice Captcha verified); tougher benchmark competition on cloned voices |
| Languages | 90+ languages on Eleven v4, v4 Turbo, Dubbing, and Scribe v3 (99 listed) |
| Value | $6/month commercial entry and 2x rollover, but API rates run higher than Polly and Google Cloud TTS standard and neural voices; Fish Audio's byte-based price is close |
| API and SDKs | ~100ms median latency on v4 Turbo and Flash v2.5, with official web and mobile SDKs |

**Bottom line:** Based on our research across current product docs and benchmarks, ElevenLabs remains our recommended all-in-one AI voice platform for creators, publishers, and product teams that want speech, cloning, dubbing, and editing under one roof. If you only need high-volume text-to-speech at a low per-character cost, Fish Audio, Amazon Polly, or Google Cloud Text-to-Speech are cheaper options.

## What ElevenLabs Does Now

Founded in 2022 by CTO Piotr Dabkowski (a former Google machine learning engineer) and CEO Mati Staniszewski (formerly at Palantir), ElevenLabs now covers eight main product areas from one monthly credit balance:

- **Text-to-Speech (TTS):** Generates speech in 90+ languages with inline audio tags, International Phonetic Alphabet (IPA) support, and pronunciation dictionaries.
- **Voice Cloning and Voice Design:** Replicates real voices from uploaded recordings, creates synthetic voices from text prompts with Voice Design v4, and opens access to over 10,000 community voices in the Voice Library.
- **ElevenCreative Studio (formerly Projects):** A multi-track audio and video timeline built for audiobooks, podcasts, and narrated video.
- **AI Dubbing:** Translates and re-voices audio and video across 90+ languages while keeping speaker tone and background audio.
- **ElevenAgents (formerly Conversational AI):** Interactive phone and web voice agents with telephony integration and per-minute billing.
- **Scribe Speech-to-Text:** Transcription models covering both recorded and real-time audio, including Scribe v3 (90+ languages, 99 listed), Scribe v3 Live, Scribe v3 Live Medical (available through ElevenAgents), Scribe v2, Scribe v2 Realtime, and Scribe v2 Medical.
- **Sound Effects and AI Music:** Text-to-SFX and text-to-music tools for background scores and cues. If you only want full AI song generation, read our [Suno AI review](https://computertech.co/suno-ai-review/).
- **Voice Changer:** Converts recorded speech into another voice while preserving original pacing and inflection via Eleven Voice Changer v2.

## Voice Models and Independent Benchmarks

ElevenLabs runs several specialized speech models instead of a single engine. Your model choice sets both latency and credit cost.

### Current Text-to-Speech and Agent Models

- **Eleven v4 (`eleven_v4`):** Launched September 28, 2026, this is ElevenLabs' flagship TTS model. It supports 90+ languages and bracketed audio tags such as `[laughs]`, `[angry]`, `[pause]`, and `[long pause]`, plus IPA and pronunciation dictionaries. It does not use SSML `<break>` tags. Single-generation limits depend on where you run it: up to 100,000 characters (~100 minutes of audio) via the API, and up to 10,000 characters in the standard web app (longer web projects go through Studio). API rates run roughly $0.08 per 1,000 characters ($80 per million).
- **Eleven v4 Turbo (`eleven_v4_turbo`):** Released alongside Eleven v4, this low-latency model covers the same 90+ languages with roughly 100ms median inference latency (excluding network overhead). Via the API, it uses a 0.5-credit-per-character multiplier, working out to roughly $0.04 per 1,000 characters ($40 per million).
- **Eleven v3 (`eleven_v3`):** Previous expressive flagship covering 70+ languages with a 5,000-character limit and inline tags such as `[excited]`, `[whispers]`, and `[sighs]`.
- **Eleven Flash v2.5 (`eleven_flash_v2_5`):** Built for fast, lower-cost API jobs, supporting 32 languages, up to 40,000 characters per API request, roughly 100ms median inference latency in current docs, and half the per-character credit cost via API.
- **Eleven Multilingual v2 (`eleven_multilingual_v2`):** Older 29-language model supporting up to 10,000 characters per API request (5,000 in the standard web app), retained for legacy voice consistency.

Beyond TTS, ElevenLabs documents **Eleven Voice Changer v2** as its speech-to-speech voice conversion model, and **Eleven Realtime v1 Mini** and **Eleven Realtime v1 Max** as complete voice-agent configurations that combine speech recognition, turn-taking, language processing, and voice generation.

### What Published Benchmarks Show

Late-2026 data from Artificial Analysis shows a tight field at the top.

On Artificial Analysis's **Provider Voice Arena** (blind human preference tests using each vendor's native voices, with documented US and UK accent filters across four content categories), Eleven v4 Turbo (1344 Elo) and Eleven v4 (1342 Elo) sit near the top. However, Alibaba's Qwen-Audio-3.1-TTS-Plus (1360 Elo) and Mistral's Voxtral 3.1 TTS (1348 Elo) rank slightly higher, and Fish Audio S3 Pro ties Eleven v4 Turbo at 1344 Elo at a much lower API price ($15 per million UTF-8 bytes vs. $40 to $80 per million characters for Eleven v4 models; byte and character counts can differ for multilingual text). Note that the Provider Voice Arena documents US and UK accent filters and four content categories rather than testing across all 90+ languages Eleven v4 supports.

On Artificial Analysis's **Controlled Voice Leaderboard**, which scores English output across eight standardized cloned voices (four US and four UK), Eleven v4 Turbo ranks 11th at 1160 Elo, trailing several commercial and open-weights models including Qwen variants, MOSS-TTS, and Seed TTS. On the **Speech Agent Arena**, ElevenLabs Agents rank third at 1070 Elo with an 89.7% task success rate, behind Google's Gemini Live Duplex 1 Medium (1107 Elo) and Cartesia Managed Agents (1106 Elo).

The buyer takeaway is clear. ElevenLabs' native voices remain near the top of blind preference tests, but you are no longer paying for a monopoly on raw speech quality. You are paying for the mix of voice quality, editing software, and developer tooling.

## Key Features: Cloning, Studio, Dubbing, Agents, and API

### Voice Cloning and Voice Library

ElevenLabs splits voice cloning into two documented tiers:

- **Instant Voice Cloning (IVC):** Included on Starter ($6/month) and above. It adapts immediately at inference time from a minimum of 10 seconds of combined audio (at least 5 seconds per file). ElevenLabs recommends 1 to 2 minutes of clean speech and advises against uploading more than 3 minutes.
- **Professional Voice Cloning (PVC):** Included on Creator ($22/month) and above. It fine-tunes a dedicated model over 3 to 6 hours (up to 24 hours under heavy load) using at least 30 minutes of clean spoken audio, with 30 minutes to 3 hours recommended. Singing is not supported, and ElevenLabs recommends 192 kbps MP3 uploads over uncompressed WAV files.

Both tiers require legal consent confirmation. Professional clones also require **Voice Captcha** verification, where the speaker reads a dynamic prompt to confirm identity. For Professional Voice Cloning of a client or actor, they must verify on their own account and share the voice privately; Instant Voice Cloning allows cloning another person's voice with permission.

Verified PVC owners can publish voices to the **Voice Library** (which currently houses over 10,000 community voices) and earn Stripe payouts when paid subscribers generate audio with their voice.

### ElevenCreative Studio (Formerly Projects)

ElevenLabs renamed its long-form Projects tool to **Studio** (now Studio 4.0) and expanded it into a multi-track audio and video editor.

Studio supports `.epub` and `.pdf` manuscript imports, chapter splitting, multi-character voice casting, manual pauses, and line-level regeneration so you do not have to re-render an entire chapter after a small edit. It also handles MP4 and MOV video imports, multilingual captions, integrated AI music and sound effects tracks, a Studio Agent co-editor, and public share links for time-stamped review.

### AI Dubbing and ElevenAgents

**AI Dubbing** (powered by Dubbing v2.5) translates and re-voices audio and video across 90+ languages with regional accent controls. According to ElevenLabs' docs, it preserves speaker tone, timing, and background soundscapes, and translates singing into the target language with similar pitch and rhythm while preserving instrumental accompaniment. Dubbing pulls from the same monthly credit balance, and Dubbing Studio opens on Starter.

**ElevenAgents** deploys interactive web and phone agents with tool calling, knowledge bases, and telephony integrations such as Twilio. Usage is billed by call minutes rather than characters, with standard concurrent call caps scaling from 4 on Free to 40 on Business (burst mode, enabled by default, allows up to 3x those limits, from 12 on Free to 120 on Business, with higher limits on Enterprise).

### API, Formats, and SDKs

ElevenLabs publishes official SDKs for Python, JavaScript/TypeScript, Swift, and Kotlin, plus frontend packages for React, React Native, and Flutter. Output formats include MP3 (up to 192 kbps), raw PCM (8 kHz to 48 kHz), 44.1 kHz / 16-bit WAV, Opus/Ogg (48 kHz), and 8 kHz u-law and A-law for telephony.

One catch for audio engineers: high-resolution 44.1 kHz PCM and WAV outputs via the API and Studio require the **Pro plan ($99/month)** or higher.

## ElevenLabs Pricing and Credit Math

**Prices checked December 2026.** ElevenLabs offers six self-serve plans plus Enterprise. Annual billing gives two months free (10 months paid upfront). Every self-serve tier from Free through Business includes **11 Full seats and 20 Basic seats**; teams needing more than 11 Full seats require Enterprise.

| Plan | Monthly | Yearly (Per Mo.) | Monthly Credits | Approx. TTS | Agent Mins | Key Plan Additions |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **Free** | $0 | $0 | 10,000 | ~10 min | 15 min | Non-commercial only (attribution required), no rollover |
| **Starter** | $6 | $5.00 | 30,000 | ~30 min | 75 min | Commercial license, Instant Voice Cloning, Dubbing Studio |
| **Creator** | $22 | $18.33 | 121,000 | ~2 hours | 275 min | Professional Voice Cloning (1 PVC), 192 kbps MP3 |
| **Pro** | $99 | $82.50 | 600,000 | ~10 hours | 1,238 min | 44.1 kHz PCM/WAV via API and Studio |
| **Scale** | $299 | $249.17 | 1,800,000 | ~30 hours | 3,738 min | 3 PVCs, 660 custom voice slots, service account API keys |
| **Business** | $990 | $825.00 | 6,000,000 | ~100 hours | 12,375 min | 10 PVCs, higher concurrency (40 standard concurrent agent calls, up to 120 in burst mode) |
| **Enterprise** | Custom | Custom | Custom | Custom | Custom | Custom seats, SLAs, priority support, SSO, HIPAA BAAs |

*Note: ElevenLabs periodically discounts the first month on lower paid tiers. Check the live checkout page before budgeting.*

### Estimating Credit Burn

Standard TTS models like Eleven v4 and Multilingual v2 consume roughly 1 credit per character. Through the API, Eleven v4 Turbo and Flash v2.5 charge 0.5 credits per character. Dubbing, Scribe, SFX, and Music draw from the same monthly credit balance at their own rates.

To illustrate how monthly quotas map to real projects, the estimates below assume roughly **6 characters per word** (including spaces) and a **150-word-per-minute** speaking pace on a 1-credit-per-character model:

| Illustrative Project | Estimated Size | Approx. Credits | Fits Plan |
| :--- | :--- | :--- | :--- |
| Four 10-minute YouTube scripts | ~6,000 words | ~36,000 | Creator ($22/mo) |
| One 5,000-word audiobook chapter | 5,000 words | ~30,000 | Starter ($6/mo) |
| Full 80,000-word audiobook | 80,000 words | ~480,000 | Pro ($99/mo) |
| App speaking 1M chars/mo (API Turbo/Flash) | 1,000,000 chars | Documented API allowance (2,475,000 chars on Pro) | Pro ($99/mo) |

For comparison, 1 million characters per month on Amazon Polly costs $4 with Standard voices, $16 with Neural voices, or $30 with Generative voices ($100 for Long-Form voices).

### Rollover, Regenerations, PAYG, and Agent Billing

- **Credit rollover:** On paid plans, unused subscription credits roll over up to twice your monthly quota, capping your total balance at 3x your monthly allowance. Free credits do not roll over.
- **Cancellation rule:** Unused subscription credits expire at the end of the billing cycle if you cancel or downgrade.
- **Free web regenerations:** On the website's Speech Synthesis tool, eligible generations get **two free regenerations** within two hours if the text, voice, and model stay the same (API and Enterprise accounts are excluded).
- **Pay-As-You-Go (PAYG) top-ups:** New self-serve subscriptions (including Free and Starter) use prepaid PAYG credit top-ups instead of postpaid overages. PAYG credits sit in a separate balance and remain valid for 12 months. Postpaid usage-based overages apply only to grandfathered legacy subscriptions and Enterprise contracts.
- **ElevenAgents overages:** Extra agent calls past your included minutes cost **$0.08 per minute** ($0.16 per minute for burst capacity), with external LLM tokens and telephony billed separately.

## Who Should Pay for ElevenLabs (and Who Should Skip It)

### Good Fit For

- **YouTube creators and video teams:** Combine narration, dubbing, captions, music, and sound effects inside Studio without managing separate subscriptions for each step. See our guide to the [best AI tools for YouTubers](https://computertech.co/best-ai-tools-for-youtubers/).
- **Audiobook authors and podcasters:** Studio supports EPUB and PDF imports, multi-character voice casting, and line-level regeneration for long scripts.
- **Localization teams:** Eleven v4 and Dubbing v2.5 cover 90+ languages while keeping a speaker's vocal identity across dubs.
- **App developers:** Official SDKs for Python, JS/TS, Swift, Kotlin, React, React Native, and Flutter pair with ~100ms median latency models (v4 Turbo and Flash v2.5) and WebSocket streaming.
- **Voice actors monetizing their voice:** Verified PVC owners can list voices in the Voice Library for usage-based Stripe payouts.

### Who Should Skip It

- **High-volume, low-margin apps:** Generating tens of millions of characters a month costs more than Polly or Google Cloud TTS standard and neural voices ($4 to $30 per million characters).
- **Buyers wanting unlimited generation:** Even with two free web regenerations per eligible clip, every new script, dub, and sound effect draws from a capped credit pool.
- **Teams prioritizing top-ranked voice agents at scale:** Artificial Analysis's Speech Agent Arena ranks Google Gemini Live and Cartesia ahead of ElevenLabs Agents, and $0.08/minute plus separate LLM and phone fees adds up fast.

## Pros and Cons

### Pros

- **Strong native voice benchmarks:** Eleven v4 and v4 Turbo rank near the top of Artificial Analysis's Provider Voice Arena, and the models support 90+ languages.
- **Long single-pass API jobs:** Eleven v4 handles up to 100,000 characters per API request (10,000 in the web app, with Studio for full books).
- **All-in-one production suite:** Studio brings voiceovers, video, captions, music, and sound effects into one workspace.
- **Generous rollover on paid tiers:** Paid plans bank unused subscription credits up to a 3x total balance cap.
- **Documented consent controls:** Professional Voice Cloning requires explicit consent confirmation and Voice Captcha identity verification.
- **Low commercial entry price:** Commercial rights and 11 Full seats start at $6/month on Starter.

### Cons

- **No unlimited plan:** Heavy producers still have to budget around monthly credit caps once past the two free web regenerations per eligible clip.
- **Expensive at API scale:** Roughly $40 to $80 per million characters on v4 models is steep next to standard and neural cloud TTS voices ($4 to $30 per million characters). Fish Audio charges $15 per million UTF-8 bytes, which works out similar or higher for non-Latin scripts.
- **High-res audio is gated:** 44.1 kHz PCM and WAV outputs via the API and Studio require the $99/month Pro tier.
- **Rivals lead on cloning and agent benchmarks:** Competitors outscore ElevenLabs on Artificial Analysis's Controlled Voice and Speech Agent leaderboards.
- **Credits vanish on downgrade:** Banked subscription credits expire when you cancel or drop to Free.

## ElevenLabs Alternatives

If credit billing or API rates do not fit your budget, five active alternatives stand out (prices checked December 2026). For a wider roundup, see our [best AI voice generators](https://computertech.co/best-ai-voice-generators/) guide.

| Tool | Starting Paid Price | Pricing Model | Best Reason to Pick It Over ElevenLabs |
| :--- | :--- | :--- | :--- |
| **Murf AI** | $19/mo (billed yearly) | Annual hour pool | Built around 200+ voices with Canva and PowerPoint integrations for slide decks. |
| **Cartesia (Sonic)** | $5/mo (100K credits) | Credits + agents | Higher Speech Agent Arena score and more entry-level credits per dollar. |
| **Fish Audio** | $15/mo (250K credits) | Credits / UTF-8 bytes | Ties Eleven v4 Turbo on Provider Voice Arena with a ~$15/1M-byte API. |
| **Amazon Polly** | $4 to $100/1M chars | Pure pay-as-you-go | Far cheaper for high-volume apps on Standard ($4), Neural ($16), or Generative ($30) voices. |
| **Google Cloud TTS** | $4 to $160/1M chars | Pure pay-as-you-go | Monthly free tier (1M to 4M chars) on selected voice families plus Chirp 3 HD voices. |

- **Murf AI:** Pick Murf if your team mainly narrates training modules and slide decks and prefers an annual hour allowance (24 hours/year on Creator at $19/month billed annually, or 96 hours/year on Business at $66/month billed annually); read our [Murf AI review](https://computertech.co/murf-ai-review/) or [ElevenLabs vs Murf AI](https://computertech.co/elevenlabs-vs-murf-ai/) comparison.
- **Cartesia:** Pick Cartesia if you are building real-time voice agents or want 100,000 commercial credits for $5/month.
- **Fish Audio:** Pick Fish Audio if you want top-tier expressive TTS via API at $15 per million UTF-8 bytes for standard S3 Pro models instead of ElevenLabs' $40 to $80 per million characters.
- **Amazon Polly:** Pick Polly if predictable, low per-character AWS billing matters more than emotional direction.
- **Google Cloud Text-to-Speech:** Pick Google Cloud TTS if you run on GCP and want 4 million free Standard/WaveNet characters or 1 million free Neural2, Chirp 3 HD, or Studio characters each month (note that Instant Custom Voice at $60/1M and listed Gemini TTS models do not include that free allowance).

If you want to turn scripts straight into stock-footage videos with AI narration, also compare our [Fliki review](https://computertech.co/fliki-review/).

## Frequently Asked Questions

### Can I publish audio from the ElevenLabs Free plan on YouTube?

Only for non-commercial use, and only with attribution. ElevenLabs allows Free-tier users to publish personal, unmonetized content if they include "elevenlabs.io" or "11.ai" in the title (or "Eleven Music" for free-tier music). Monetized YouTube channels, ads, and paid client work require at least the Starter plan ($6/month).

### What is the difference between Instant and Professional Voice Cloning?

Instant Voice Cloning (Starter and above) adapts immediately from at least 10 seconds of audio, with 1 to 2 minutes recommended. Professional Voice Cloning (Creator and above) trains a dedicated model over 3 to 6 hours using at least 30 minutes of clean spoken audio (up to 3 hours recommended) and requires Voice Captcha identity verification.

### What happens to unused ElevenLabs credits each month?

On paid plans, unused monthly subscription credits roll over up to twice your monthly quota, capping your total balance at 3x your plan's monthly allowance. Free credits do not roll over. If you cancel or downgrade, unused subscription credits expire at the end of your billing period. Prepaid PAYG top-ups expire 12 months after purchase.

### How many languages does ElevenLabs support?

Eleven v4, Eleven v4 Turbo, and Dubbing v2.5 support 90+ languages, and Scribe v3 transcription also supports 90+ languages (99 listed in ElevenLabs' docs). Older TTS models cover fewer: Eleven v3 supports 70+, Flash v2.5 supports 32, and Multilingual v2 supports 29.

### How much do ElevenLabs voice agents cost per minute?

Every self-serve plan includes a starting block of agent minutes, from 15 minutes on Free up to 12,375 minutes on Business. Additional calls cost $0.08 per minute ($0.16 per minute for burst usage), and external LLM and telephony fees are billed separately.

## Final Recommendation

Based on our research into current pricing, documentation, and benchmarks, we are keeping ElevenLabs' 4.5/5 editorial rating because, in our view, it remains the most complete all-in-one AI audio platform for creators and teams that want voice generation, 90+ language dubbing, multi-track Studio editing, Scribe transcription, and mobile-ready SDKs in one subscription.

Start on the Free plan to evaluate how your scripts sound in Eleven v4. Upgrade to **Starter ($6/month)** for commercial rights and roughly 30 minutes of ElevenCreative speech (or roughly 75 minutes of v4 / 150 minutes of v4 Turbo through the API), or **Creator ($22/month)** for regular video/podcast publishing and Professional Voice Cloning. Step up to **Pro ($99/month)** only if you produce full audiobooks or need 44.1 kHz PCM/WAV output. If low per-character API cost matters most, look at Fish Audio, Amazon Polly, or Google Cloud TTS instead.

## Sources
https://elevenlabs.io/pricing - Verified Dec 2026 self-serve tiers (Free $0/10K, Starter $6/30K, Creator $22/121K, Pro $99/600K, Scale $299/1.8M, Business $990/6M, Enterprise), annual 2-months-free pricing, Scale 660 custom voice slots and service account API keys, Enterprise priority support, web app character limits (10,000 for Eleven v4; 5,000 for other models), two free website regenerations within 2 hours, and credit rollover/PAYG rules.
https://elevenlabs.io/pricing/api - Verified API rates for Eleven v4 ($80/1M chars, 1 credit/char) and Eleven v4 Turbo ($40/1M chars, 0.5 credits/char), Starter API allowances (~75 min / 75,000 chars v4 and ~150 min / 150,000 chars v4 Turbo), and Pro API allowances (1,238,000 v4 chars and 2,475,000 v4 Turbo/Flash chars).
https://elevenlabs.io/pricing/agents - Verified included ElevenAgents minutes (15 to 12,375), standard concurrency tiers (4 to 40 on self-serve, with default burst mode up to 3x from 12 to 120), $0.08/minute standard overage, and $0.16/minute burst rate.
https://elevenlabs.io/docs/help-center/account/workspaces/are-full-seats-included-in-my-plan - Verified all self-serve plans (Free through Business) include 11 Full seats and 20 Basic seats, with Enterprise required above 11 Full seats.
https://elevenlabs.io/docs/overview/administration/billing - Verified prepaid PAYG top-ups across self-serve plans and legacy/Enterprise status of postpaid usage-based overages.
https://elevenlabs.io/docs/help-center/legal/can-i-publish-the-content-i-generate-on-the-platform - Verified Free plan non-commercial publishing with required title attribution ("elevenlabs.io" or "11.ai" in the title, or "Eleven Music" for free-tier music) and commercial license requirement on paid tiers.
https://elevenlabs.io/docs/overview/models - Verified model lineup (Eleven v4, v4 Turbo, v3, Flash v2.5, Multilingual v2), ~100ms median latency for both v4 Turbo and Flash v2.5, API character limits (100,000 on v4, 40,000 on Flash v2.5, 10,000 on Multilingual v2, 5,000 on v3), Scribe lineup (v3, v3 Live, v3 Live Medical via ElevenAgents, v2, v2 Realtime, v2 Medical), Eleven Voice Changer v2 as speech-to-speech, and Eleven Realtime v1 Mini/Max as complete voice-agent models.
https://elevenlabs.io/docs/overview/capabilities/speech-to-text/ - Verified Scribe speech-to-text support for 90+ languages (99 listed; 102-language figure applies to the FLEURS benchmark).
https://elevenlabs.io/docs/changelog/2026/9/28 - Verified September 28, 2026 launch of Eleven v4 and Eleven v4 Turbo.
https://elevenlabs.io/v4 - Verified Free plan access to Eleven v4 and inline audio tags.
https://elevenlabs.io/docs/capabilities/text-to-speech - Verified IPA/pronunciation dictionaries, no SSML break tags on v4, SDKs (Python, JS/TS, Swift, Kotlin, React, React Native, Flutter), and output formats (MP3 up to 192 kbps, PCM, 44.1 kHz WAV, Opus/Ogg, u-law/A-law, Pro-tier 44.1 kHz requirement).
https://elevenlabs.io/docs/product-guides/voices/voice-cloning - Verified Instant Voice Cloning (10s minimum, 1-2 min recommended, max 3 min advised, Starter+) and Professional Voice Cloning (30 min minimum, 30 min to 3 hours recommended, no singing, 3-6 hr training up to 24 hr, 192 kbps MP3 recommendation, Voice Captcha verification, Creator+).
https://elevenlabs.io/docs/overview/capabilities/voices - Verified over 10,000 community voices in the Voice Library, Stripe payout sharing, Voice Captcha requirement for Professional Voice Cloning, and permission requirement for Instant Voice Cloning.
https://elevenlabs.io/docs/help-center/product/voices/my-voices/what-is-my-voices - Verified that self-verification applies to Professional Voice Cloning while Instant Voice Cloning permits cloning another person's voice with permission.
https://elevenlabs.io/docs/help-center/other/what-is-eleven-labs - Verified 2022 founding by CTO Piotr Dabkowski (ex-Google) and CEO Mati Staniszewski (ex-Palantir).
https://elevenlabs.io/studio - Verified Studio 4.0 (formerly Projects): EPUB/PDF import, multi-character casting, MP4/MOV video timeline, captions, AI music/SFX, Studio Agent, share links, and Pro-tier 44.1 kHz WAV export.
https://elevenlabs.io/dubbing - Verified Dubbing v2.5 support for 90+ languages, regional accents, speaker tone and background audio preservation, and translating singing into the target language with similar pitch and rhythm while preserving instrumental accompaniment.
https://artificialanalysis.ai/text-to-speech/leaderboard/provider-voice/ - Verified Provider Voice Arena Elo rankings (Qwen-Audio-3.1-TTS-Plus 1360, Voxtral 3.1 TTS 1348, Fish Audio S3 Pro 1344, Eleven v4 Turbo 1344, Eleven v4 1342) and documented US/UK accent filters across four content categories.
https://artificialanalysis.ai/text-to-speech/leaderboard/controlled-voice/ - Verified English Controlled Voice Leaderboard (8 standardized voices: 4 US, 4 UK; Eleven v4 Turbo 11th at 1160 Elo trailing Qwen, MOSS-TTS, and Seed TTS).
https://artificialanalysis.ai/speech-to-speech/arena - Verified Speech Agent Arena (ElevenLabs Agents 3rd at 1070 Elo and 89.7% task success rate, behind Gemini Live Duplex 1 Medium at 1107 and Cartesia Managed Agents at 1106).
https://murf.ai/pricing - Verified Murf Studio Creator ($19/mo billed annually at $228 for 24 hrs/year, 200+ voices, Canva integration) and Business ($66/mo billed annually at $792 for 96 hrs/year, PowerPoint integration).
https://cartesia.ai/pricing - Verified Cartesia Sonic plans (Free $0/20K credits, Pro $5/mo for 100K credits with commercial license and instant cloning, Startup $49/mo, Scale $299/mo).
https://fish.audio/pricing - Verified Fish Audio plans (Free $0/8K credits, Plus $15/mo for 250K credits, Pro $100/mo, Max $999/mo) and API rates ($15/1M UTF-8 bytes for standard S3 Pro models).
https://fish.audio/blog/fish-audio-s3-pro/ - Verified Fish Audio S3 Pro API billing at $15 per million UTF-8 bytes.
https://aws.amazon.com/polly/pricing/ - Verified Amazon Polly pay-as-you-go rates ($4 Standard, $16 Neural, $30 Generative, $100 Long-Form per 1M characters).
https://cloud.google.com/text-to-speech/pricing - Verified Google Cloud TTS character rates ($4 Standard/WaveNet, $16 Neural2, $30 Chirp 3 HD, $60 Instant Custom Voice, $160 Studio per 1M characters), Gemini TTS token pricing, and selected voice family monthly free tiers (4M Standard/WaveNet; 1M Neural2, Chirp 3 HD, Studio; none for Instant Custom Voice).

