# computertech-ai-data

AI model API pricing and benchmark scores, 100+ GPUs, and local-model VRAM needs, plus small helpers (`estimateCost`, `fit`, `whatCanRun`). By [computertech.co](https://computertech.co).

```js
import { loadModels, loadGpus, loadLocalModels, findByName, estimateCost } from "computertech-ai-data";
const { models } = await loadModels({ live: true }); // live = freshest copy from jsDelivr, falls back to bundled
console.log(estimateCost(findByName(models, "Claude Sonnet 5.5"), 1_000_000, 200_000));
```

Raw JSON: `https://cdn.jsdelivr.net/gh/sawyer7123/computertech-data@main/data/models.json` (also `gpus.json`, `local-models.json`). MIT; please link back to computertech.co.
