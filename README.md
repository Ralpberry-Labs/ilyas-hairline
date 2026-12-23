# Ilya’s Hairline

An unofficial WebGL barbershop featuring a 3D likeness of Ilya Sutskever. Shave his hair, beard and eyebrows, trim a wig with scissors, or pull his cheeks and ears to watch them spring back. Use the arrows to rotate the head and **Reset hair** to restore the original style.

## Run locally

Run `npm ci` followed by `npm run build`. Serve `dist` over HTTP (for example `npx serve dist`) and open it in a WebGL 2 browser. Meshes are packed losslessly and all assets have hashed names, so browsers keep them. For a single HTML file that works offline, run `node build.mjs --offline game.html`.

## Deploy

Run `npm run deploy` after authenticating Wrangler with the Cloudflare account that owns the classic Pages project. It uploads the static `dist` directory to the production branch of the `ilyas-hairline` Pages project.

The model is a reconstruction from reference photographs and a generated character sheet. The app has no connection to or endorsement from Ilya Sutskever.

## Launch video

The launch film is 19 seconds of the real WebGL game, captured frame by frame and set in photographed barbershops, with an original beat. `trailer/` holds the script for the earlier trailer, not this film. Background photos: “Barber Shop” by Anna Tesar, “Dom’s Barber Shop” by CLender and “Alternate View of The Barber Shop” by Sam Howzit (all CC BY 2.0, cropped, blurred and graded), and “barber shop interior Shawnee Town” by Carol M. Highsmith (CC0).

## Reactions and sharing

Cutting and shaving can make Ilya duck, raise his hands and tear up. The sound control mutes reaction audio. Each character has a different stock synthetic voice; none is a recording or clone of the real person. This is a parody, not affiliated with or endorsed by anyone depicted.

The hands are shaped and textured from a generated photoreal hand sheet, with a separate skin version for each character matched to their face. They are reconstructions, not photos of anyone's actual hands.

After a hairstyle change, the share prompt opens an editable X draft. The link restores the style and an approximate cut pattern on a 64 × 24 scalp grid. Save a snapshot to attach the exact appearance to a post.

The chair picker includes Ilya Sutskever, Jeff Bezos, Marc Andreessen, Satya Nadella, and Marques Brownlee. Guest heads load on demand from separate fitted meshes and texture turnarounds. Each guest keeps their own current haircut while you switch chairs. Guest assets require serving the build over HTTP.
