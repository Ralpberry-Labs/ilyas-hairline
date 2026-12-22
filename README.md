# Ilya’s Hairline

An unofficial WebGL barbershop featuring a 3D likeness of Ilya Sutskever. Shave his hair, trim a wig with scissors, or pull his cheeks and ears to watch them spring back. Use the arrows to rotate the head and **Reset hair** to restore the original style.

## Run locally

Run `npm ci` followed by `npm run build`. Open `dist/index.html` in a WebGL 2 browser. The game bundles its mesh, textures, and Three.js into the HTML and works offline.

## Deploy

Run `npm run deploy` after authenticating Wrangler with the Cloudflare account that owns the classic Pages project. It uploads the static `dist` directory to the production branch of the `ilyas-hairline` Pages project.

The model is a reconstruction from reference photographs and a generated character sheet. The app has no connection to or endorsement from Ilya Sutskever.

## Launch video

The trailer shows gameplay captured from the actual WebGL scene. It uses original synthesized music and sound effects. To regenerate it, install the root dependencies and the separate dependencies in `trailer/`, then run `bash trailer/render.sh` with Chrome, FFmpeg and Python with NumPy installed.
