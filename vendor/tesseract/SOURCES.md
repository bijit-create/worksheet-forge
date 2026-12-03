# On-device OCR

Worksheet Forge serves these files from the same site as the checker. The Word document and its images stay in the browser.

| File | Source |
| --- | --- |
| tesseract.min.js, worker.min.js | [Tesseract.js 6.0.1 distribution](https://github.com/naptha/tesseract.js/tree/v6.0.1) |
| tesseract-core-lstm.wasm.js | [Tesseract.js Core 6.0.0](https://www.npmjs.com/package/tesseract.js-core/v/6.0.0) |
| eng.traineddata.gz | [Project Naptha's English fast model](https://tessdata.projectnaptha.com/4.0.0_fast/eng.traineddata.gz), from the [Tesseract fast-model family](https://github.com/tesseract-ocr/tessdata_fast) |

The OCR components are redistributed under the [Apache License, Version 2.0](LICENSE). The packaged runtime and model files retain their upstream contents.
