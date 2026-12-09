# Board sources

These are the source files of the 29 boards on the design canvas
(https://claude.ai/artifact/LNoQvaKi2GaGtkRGj9id7L), kept here so the design is versioned with the project.

- Each `*.dc.html` file is one board: plain HTML and inline CSS, with a small script on the interactive boards (product, bag, sign-in, checkout, wishlist, the phone menu, filter sheet, product, bag and checkout).
- `canvas.json` is the canvas index: board positions, sizes, titles and pages.
- Photographs are referenced as `/_blob/<id>`. They are stored with the canvas, so they show only when the boards are opened on the canvas, not from this folder.
- The shared header, footer, product cards and order summary are identical across boards. When building, take them from `Components.dc.html` and `DESIGN.md` §8.
