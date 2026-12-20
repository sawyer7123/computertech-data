# Local AI Lab: shared contract (Dec 17 2026)

Goal: computertech.co/local-ai-lab/ lets a visitor click one button; a small LLM runs in their browser (WebGPU via WebLLM),
we measure real tokens/sec on their hardware, they share it anonymously, and per-GPU + per-model pages appear
automatically once a page has 5+ shared runs. $0 to run. Design: /mnt/project-files/design-references/ tokens
(void #04070B, panel #0A131B, line #16323F, cyan #3FE0FF primary, amber #FFB547 one highlight per view, crimson #FF4258 rare,
ink #E8F7FC, muted #93AEB9; Schibsted Grotesk body, IBM Plex Mono telemetry labels, Anton for big numbers, EB Garamond italic verdicts).
No stock/AI images; visuals in code (SVG/canvas/CSS). Plain words for a non-technical reader.

## Engine
WebLLM 0.2.79 from https://cdn.jsdelivr.net/npm/@mlc-ai/web-llm@0.2.79/+esm (already proven on a real GTX 1080 Ti).
Use q4f16_1 when adapter.features.has("shader-f16"), else q4f32_1.

## Tests (fixed so runs are comparable)
| test   | label       | model ids (f16 / f32)                                                      | download  | needs VRAM |
|--------|-------------|-----------------------------------------------------------------------------|-----------|-----------|
| quick  | Quick (360M)| SmolLM2-360M-Instruct-q4f16_1-MLC / SmolLM2-360M-Instruct-q4f32_1-MLC      | ~270 MB   | ~0.4 GB |
| small  | Small (1B)  | Llama-3.2-1B-Instruct-q4f16_1-MLC / Llama-3.2-1B-Instruct-q4f32_1-MLC      | ~0.7 GB   | ~0.9 GB |
| medium | Medium (3B) | Llama-3.2-3B-Instruct-q4f16_1-MLC / Llama-3.2-3B-Instruct-q4f32_1-MLC      | ~1.8 GB   | ~2.3 GB |
| heavy  | Heavy (8B)  | Llama-3.1-8B-Instruct-q4f16_1-MLC / Llama-3.1-8B-Instruct-q4f32_1-MLC      | ~4.5 GB   | ~5 GB  |
Fixed prompt for every test: "Explain how a refrigerator works, step by step, in plain words." with
max_tokens 256, temperature 0, ignore_eos true, stream true, stream_options {include_usage:true}. One warm-up call first
(max_tokens 8). Speed = usage.extra.decode_tokens_per_s; prefill = usage.extra.prefill_tokens_per_s.

## Worker API (https://ct-crowd.sawyer7123.workers.dev, CORS only for https://computertech.co + www + localhost:8080)
1. GET /v1/nonce?model=<model id>  -> {nonce:"<string>"}  (call when the test starts, before downloading)
2. POST /v1/bench JSON (max 2 KB):
   {gpu:"<exact name from data/gpus.json>", model:"<model id>", tps:Number, prefill:Number|null,
    os, browser, vendor, arch,            // as the existing checker sends (coarse values)
    nonce:"<from step 1>", tokens:<usage.completion_tokens>, e2e:<usage.extra.e2e_latency_s>, ttft:<usage.extra.time_to_first_token_s>,
    gpuSource:"auto"|"manual"}           // auto = picked by WebGL/WebGPU detection and the visitor did not change it
   Responses: 200 {ok:true}; 409 duplicate (already shared this card+model today); 422 {error:"outlier"|"unknown_gpu"|...}; 429 rate limited; 403 origin.
3. GET /v1/export -> {updated, benchmarks:[{gpu, model, samples, rejectedOutliers, tokensPerSec:{median,p25,p75,min,max},
   prefillTokensPerSec, byOs:{Windows:{samples,median}}, confidence:"low|medium|high", lastSeen:"YYYY-MM-DD"}], fixes:[...]}
   (cached 1 h). Same data is mirrored daily to https://cdn.jsdelivr.net/gh/sawyer7123/computertech-data@main/data/measured-speeds.json

## URLs
- Hub + benchmark (WordPress page, built like other /tools/ pages): https://computertech.co/local-ai-lab/
- Auto pages (rendered by mu-plugin ct-ai-lab.php, only when the page has >= 5 trimmed samples; else 404):
  /local-ai-lab/gpu/<slug>/    e.g. /local-ai-lab/gpu/rtx-3060/   (slug = lowercase gpu name, non-alnum -> "-", trimmed; "Ryzen AI Max+ 395" -> ryzen-ai-max-plus-395)
  /local-ai-lab/model/<test>/  e.g. /local-ai-lab/model/llama-3-1-8b/ ; slugs: quick=smollm2-360m, small=llama-3-2-1b, medium=llama-3-2-3b, heavy=llama-3-1-8b
  A GPU page counts samples summed over all its tests; a model page counts samples summed over all GPUs; listed rows within a page may each have fewer, shown with a confidence label.
