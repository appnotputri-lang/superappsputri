Local KTP OCR assets

- Tesseract.js 7.0.0 browser bundle and worker, Apache-2.0.
- Tesseract.js Core 7.0.0 WebAssembly assets, Apache-2.0.
- Indonesian `ind` traineddata 4.0.0_best_int, @tesseract.js-data/ind 1.0.0, MIT.

These assets are served from this application so KTP images and OCR model requests stay on the app's own origin. The source image is processed in a browser Web Worker and is not uploaded or saved by the OCR helper.
