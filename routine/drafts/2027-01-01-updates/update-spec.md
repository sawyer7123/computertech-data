# Jan 1, 2027 update spec (freshness updates under Sawyer's update rule)

Gemini researched these updates, GPT Astra fact-checked them, and Claude fixed the claims GPT flagged. Before writing each fact, recheck it on the vendor page linked next to it. If the vendor page disagrees with this spec, follow the vendor page and tell us. No picks or rankings change, and no claims that we tested anything.

## A. /best-ai-video-generators/

Title and header: change "(December 2026)" to "(January 2027)". Set the visible "Updated" date to January 1, 2027, since this content really was rechecked.

Quick answer box (new, top of page, about 60 words, keeps our current picks): "Quick answer: Google's Gemini video model (Omni Flash) is our best overall pick for realistic clips with sound. Kling is the best value, with plans around $10 a month. For free, Wan 2.2 and LTX run on your own PC. Prices checked January 1, 2027."

Entries and the comparison table:
1. **Google.** Rename the entry to "Google Gemini video (Omni Flash, Veo 3.1 Lite)". Google now promotes Gemini Omni Flash 1.2 for video. Veo 3.1 Fast and Quality left Flow on Dec 5, 2026, and Veo 3.1 Lite remains. Google Vids gives up to 3 free 15-second Omni Flash clips a month. Google AI Pro costs $19.99 a month or $199.99 a year. Check whether Omni Flash produces audio before writing "Yes" in the native audio column. Sources: https://ai.google.dev/gemini-api/docs/video, https://support.google.com/flow/answer/16352836, https://blog.google/products-and-platforms/products/workspace/omni-1-2-flash-google-vids/, https://one.google.com/about/google-ai-plans/
2. **Kling.** Name Kling 4.0. Kling 4.5 Preview is in early access and makes clips up to 45 seconds. Standard is about $10 a month, with a promotional first month and $8.80 renewals; it gives 1080p with no watermark. Free daily credits depend on current promotions. Sources: https://kling.ai/dev/model-release/kling-4-5-preview, https://kling.ai/global/membership/membership-plan
3. **Runway Gen-4.5.** Set native audio to "No", because Runway says Gen-4.5 doesn't generate audio. Clips run up to 10 seconds. The 125 free credits are one-time, and Gen-4.5 needs a Standard plan or higher. Prices are unchanged. Sources: https://runway.com/pricing, https://runway.com/articles/can-ai-generate-videos-with-sound
4. **Seedance.** Rename to Seedance 2.6, which replaces 2.5. It makes up to 30 seconds with native audio, and 4K on the full 2.6 model (Flash tops out at 1080p). Dreamina costs about $15 a month. Replace the "$0.20 to $0.30 per second" API line with "API priced per token through BytePlus ModelArk". Source: https://docs.byteplus.com/en/docs/ModelArk/seedance-2-6
5. **Luma.** Rename to Ray 3.2. Plus costs $30 a month or $25 a month billed yearly. Keep native audio as "No". Source: https://lumalabs.ai/pricing
6. **Wan and LTX.** Keep Wan 2.2 as the open release. Wan 3.0 (a paid API, generally available since Aug 2026) and HappyWan (Dec 2026, up to 45 seconds with audio) are hosted. For LTX, name LTX-2.5. Its weights use the LTX-2.x Community License, free for companies under $10 million in annual revenue. LTX Studio Lite costs $15 a month or $12 a month billed yearly. Sources: https://www.alibabacloud.com/blog/wan3-0-at-general-availability_603505, https://help.ltx.io/hc/en-us/articles/32485308551570-Is-the-LTX-model-open-source, https://ltx.io/studio/pricing
7. **Pika.** Name Pika 2.5 and H3 Flex. H3 Flex has native audio and makes clips up to 15 seconds. There is a free plan with no monthly credits. Starter costs $8 a month billed yearly or $10 monthly. Source: https://pika.art/pricing
8. **Adobe Firefly.** Standard costs $9.99 a month. Clips run 5 seconds. Sound comes from Adobe's separate sound and speech tools. Source: https://www.adobe.com/products/firefly/plans.html
9. **Higgsfield.** Starter costs $19 a month. Free generations "can" carry a watermark. Source: https://higgsfield.ai/pricing
10. **Synthesia and HeyGen.** Synthesia Starter costs $19 a month or $14 a month billed yearly. HeyGen Creator costs $29 a month or $24 a month billed yearly and uses Avatar 6. Sources: https://www.synthesia.io/pricing, https://www.heygen.com/pricing
11. **Pictory and InVideo.** Replace "Varies" with real prices. Pictory Starter costs $29 a month or $25 a month billed yearly, with a 14-day trial. InVideo's Starter price comes from its pricing page. Sources: https://pictory.ai/pricing/, https://invideo.io/pricing/

"What changed in 2026": add one line each for the December launches:
- Seedance 2.6
- Kling 4.5 Preview
- HappyWan
- Meta Muse Video 2, launched Dec 16, 2026, in Muse and the API (https://research.meta.ai/blog/muse-video2-and-image2)
- Veo 3.1 Fast and Quality retired from Flow on Dec 5

New FAQs (add 3):
- **Which AI video generator is best for YouTube videos?** For scripted or faceless videos, Pictory turns scripts into videos from $25 a month billed yearly. For presenter-led videos, HeyGen Creator costs $24 a month billed yearly and makes videos up to 30 minutes. For short cinematic clips, see our top picks above.
- **What's the cheapest AI video generator with no watermark?** Pika Starter costs $8 a month billed yearly, with no watermark and commercial use. Kling Standard costs about $10 a month and removes the watermark at 1080p. Wan 2.2 is free if you run it on your own PC.
- **Which AI video generators make sound?** Google's Gemini video (check first), Kling, Seedance 2.6, Wan 3.0 and HappyWan, LTX-2.5 and Pika H3 Flex generate audio with the video. Runway Gen-4.5 and Luma Ray 3.2 make silent clips, and Adobe adds sound with separate tools.

Also remove the stray Veevid link inside the last FAQ answer.

## B. /openjarvis-review/

Quick answer box (top of page): "OpenJarvis is a free, open-source (Apache 2.0) framework for running personal AI agents on your own computer. Researchers at Stanford's Scaling Intelligence Lab and Hazy Research built it. Its tools start switched off. If you enable shell or file tools, they run as your user, so review the install script first and consider a container."

FAQs (add or replace):
- **What is OpenJarvis?** It's a local-first, open-source framework for building personal AI agents on your own hardware. It connects local model engines such as Ollama, llama.cpp, vLLM and SGLang with agents, memory, file tools and MCP servers. The software is free. Hardware and electricity still cost money, and optional cloud APIs follow each provider's pricing. (https://github.com/open-jarvis/OpenJarvis)
- **Is OpenJarvis from Stanford?** Yes. It's published by researchers at Stanford's Scaling Intelligence Lab and Hazy Research (https://scalingintelligence.stanford.edu/blogs/openjarvis/). The code lives under the open-jarvis GitHub organization, not a Stanford account. It's an academic open-source project with no commercial warranty.
- **What's the OpenJarvis install command?** On macOS, Linux or WSL2, the README gives: `curl -fsSL https://open-jarvis.github.io/OpenJarvis/install.sh | bash`. Copy the command exactly from the README and confirm it matches before publishing. It installs uv, a Python environment, Ollama and a starter model. On Windows, use the PowerShell line from the README. Download and read the script before you run it.
- **Is OpenJarvis safe?** Agent tools start switched off in ~/.openjarvis/config.toml. Once you enable them, tools such as shell_exec and file_write run as your user. Some tools ask for confirmation, depending on how you launch the agent. An optional container sandbox is documented. allowed_dirs limits file tools only, not shell or code tools. Run it in a container or virtual machine if you enable shell access. (https://open-jarvis.github.io/OpenJarvis/user-guide/system-access/)
- **OpenJarvis vs OpenUltron?** OpenUltron is a separate voice assistant for Windows and Android built on OpenJarvis by an independent developer (https://github.com/codeWithNitish01/OpenUltron). Stanford doesn't maintain it.

## C. Midjourney review

Add these FAQs:
- **Is Midjourney still running?** Yes. It runs on the web and Discord. V9 became the default model on Dec 9, 2026, adding longer prompts, better text in images and a 4K upscaler. Midjourney also faces a copyright lawsuit from major studios. (https://docs.midjourney.com/hc/en-us/articles/32199405667853-Version)
- **Is Midjourney Basic worth it?** Basic costs $10 a month, or $8 billed yearly. It includes about 3.3 hours of Fast GPU time and no Relax mode, so it suits light use. Standard ($30) adds 15 Fast hours and unlimited Relax images. (https://docs.midjourney.com/hc/en-us/articles/27870484040333-Comparing-Midjourney-Plans)
- **Why do some people say Midjourney looks generic?** Some users say its default style looks too polished. Midjourney offers three ways to change that: Raw mode, a lower Stylize value (the default is 100), and Personalization profiles or moodboards. (Link Midjourney's docs for Raw, Stylize and Personalization.)
- **What do Reddit users think of Midjourney?** Opinions are mixed. Some praise V9's image quality, while others prefer rivals for precise edits. This is general community sentiment, not our own test.
