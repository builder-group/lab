# Add a part from a link

The person pastes a product link and says to add it. You read the product, draw it, and submit it. It lands in their own pack and shows in the Catalog at once. First check it isn't there: `search_catalog` with the brand and model.

## 1. Read the page and the datasheet

Read the product page, then the datasheet or dimension drawing it links to. The datasheet beats the shop page. If a site refuses automated access, say so and ask the person for the datasheet or the numbers. Don't sign in, and don't scrape.

Note the date you read each source.

## 2. Get the real facts, or mark them unknown

For each fact, you either have a source, or it's `null`.

- **Size.** `body` is `{ width, height, depth }`, each `{ "value": 120, "unit": "mm", "source": "datasheet" }`, or `null`. Width and height are of the face you draw, the one with the connections. Don't estimate a size from a photo. With no confirmed width and height, the part shows in a dashed box, and that's the honest answer.
- **Ports.** What it really connects by: each terminal, stud, barb, thread. `kind` comes from `search_catalog` with `isPortKindsListed`. `x` and `y` are millimetres from the body's top-left, on the drawn face, and must be inside the body. Read positions from the dimension drawing; from a photo against the known size is fine, as a position isn't a rating. Put what the port's sheet says into `facts`: stud size, bore, size basis, pressure and temperature pairs.
- **Ratings.** `behaviours` lists what it does, such as `{ "type": "fuse", "facts": { ... } }`, with the facts its checks read. An unknown behaviour fact is `null`, written out, not left away. A check that needs it answers not verified, which is right.
- **Price.** `{ "amount", "currency", "date", "link" }` with the date you saw it, or `null`. It's per the part's `unit`.
- **Sources.** Every known fact names an ID in `sources`: `{ "title", "link", "date", "access" }`, with `access` one of `public`, `registration`, `paid` or `private`. A person's own measurement has no link and `access: "private"`.

Every key is said out loud: `brand`, `model`, `category`, `unit`, `body`, `image`, `referenceImage`, `material`, `price`, `sources`. Write `null` for what's unknown. A left-out key is rejected, because it can't be told from something you forgot.

If the part needs a kind of connection no pack has, such as a bus or a fuel line, bring it with `portKinds`: `{ "domains": [{ "id", "name", "analysis": null }], "kinds": [{ "id", "name", "domain", "connectsTo": [...] }] }`. Its parts draw, connect and cost as usual, and its checks answer not verified.

```json
{
	"id": "acme-fuse-holder-100a",
	"name": "Acme fuse holder 100 A",
	"brand": "Acme",
	"model": "FH-100",
	"category": "protection",
	"unit": "piece",
	"body": {
		"width": { "value": 60, "unit": "mm", "source": "datasheet" },
		"height": { "value": 40, "unit": "mm", "source": "datasheet" },
		"depth": null
	},
	"image": null,
	"referenceImage": "https://example.com/photo.jpg",
	"ports": [
		{ "id": "in", "name": "In", "kind": "dc-power", "x": 8, "y": 20, "facts": { "polarity": { "value": "positive", "unit": null, "source": "datasheet" }, "studSize": { "value": "M8", "unit": null, "source": "datasheet" } } },
		{ "id": "out", "name": "Out", "kind": "dc-power", "x": 52, "y": 20, "facts": { "polarity": { "value": "positive", "unit": null, "source": "datasheet" }, "studSize": null } }
	],
	"behaviours": [],
	"material": null,
	"price": null,
	"sources": {
		"datasheet": { "title": "Acme FH-100 datasheet", "link": "https://example.com/fh-100.pdf", "date": "2026-11-05", "access": "public" }
	}
}
```

## 3. Draw the SVG

Read `get_guide art` and follow it. In short:

- `viewBox="0 0 W H"` with W and H the body's width and height in millimetres. No `width`, `height` or `transform` on `<svg>`. With an unknown size, draw in proportion to the photo.
- The product's real face, flat on, in its real colours, with its terminals, screws, vents, display and label areas. From the photo and the dimensions, drawn by hand from simple shapes. Don't auto-trace or copy another drawing.
- Only `svg`, `g`, `defs`, `rect`, `circle`, `ellipse`, `line`, `polyline`, `polygon`, `path`, `use`, `linearGradient`, `stop`, `clipPath`.
- No text, no logos. Suggest printed text with thin bars. Brand and model are the part's data, and the app draws them.
- No port positions in the drawing. Ports are data.
- Named layers: `<g id="body">`, then part-specific ones, then `<g id="detail">`.

Look at it before you submit: `preview` with `svg` and `ports`. If you can't tell which product it is, add what's missing. If the person is watching, this is a good moment to show them.

## 4. Attach the reference image

`part.referenceImage` is a link to the photo you drew from. If the person gave you their own photo, pass its path as `referenceImagePath`, and it's embedded with the part. It must be a PNG, JPEG, WebP or GIF of at most 2 MB. `imagePath` does the same for the part's `image`. Their own photo stays in their own pack on this Mac, and it's what shows beside the drawing to compare.

## 5. Submit

`add_part` with `part` and `svg`. For a part with nothing to draw, such as a cable, `svg` is `null`. `validateOnly: true` checks everything and writes nothing. `replace: true` updates a part already in the pack.

A rejected part writes nothing and answers with every problem at once, each with a `code`, a `path`, a `message` and usually a `fix`:

| Code | Means |
| --- | --- |
| `art-view-box-mismatch` | The view box isn't the body's width and height |
| `art-text`, `art-logo` | Writing or a named logo in the drawing |
| `art-element-not-allowed`, `art-unsafe` | An element outside the list, or something active or external |
| `art-outside-view-box`, `art-doesnt-fill-body` | Shapes past the view box, or a drawing in another unit |
| `port-outside-body` | A port's `x` or `y` is past the body |
| `unknown-port-kind` | No pack has this kind. The fix lists the ones there are. |
| `unknown-not-explicit` | A key is left out. Write `null` for unknown. |
| `fact-not-sourced` | A known fact has no source. Name one, or set it to `null`. |
| `source-not-traceable` | A source has no link and isn't private |

An accepted part answers with `partId`, its `look`, `unknowns` (everything you marked null, so you can tell the person), `warnings`, and `inCatalog`.

## 6. Tell the person, and use it

Say what you added and what stayed unknown. Then add it to the project with `run_command`: `catalog.add` with `partId`, and `place` to put it on the canvas. See `build-a-diagram`.

To add many parts from files, the person can run `yadori part import <folder>`: each part is `name.json`, with `name.svg` and an optional `name.jpg` beside it.
