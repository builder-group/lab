# Words

Use these words in the app, docs, code and agent tools. Each thing has one name.

| Word | Meaning | Not |
| --- | --- | --- |
| Catalog | Everything available to add, like a store. Comes from packs. Nothing in it belongs to the project yet. The add panel is where it shows. | Library, store |
| Parts list | What this project needs, across all canvases, with status and price. Short form: Parts. | BOM, bill of materials |
| Part | One product or material on the parts list, or one entry in the catalog. | Component, item, node |
| Pack | A versioned bundle of catalog parts, drawings, tables and rules. | Plugin, extension |
| Canvas | A place you arrange parts. A project has one or more. | Board, page, sheet |
| Placed | A part that sits on a canvas. A part can be on the list and not placed yet. | Instance |
| Frame | A named rectangle holding placed parts. Can be marked real size. | Zone, section |
| Group | A named set of things that move together. | |
| Port | A place on a part you connect to. | Terminal, anchor, pin |
| Connection | A line between ports on a canvas. Shown by its material when known, as Cable or Hose. A multi-core cable is one connection with several conductors. | Wire, edge, link |
| Run | The physical length a connection takes from a roll. Used in length and materials, and as `run` in code. | Segment |
| Joint | Two ports joined with no cable, such as a fuse bolted to a battery. | Direct connection |
| Roll | What you draw with: a length of cable or hose you pick up. Drawing with none is undecided: no material chosen yet. | Spool, marker |
| Check | One rule applied to the project. A problem it finds is shown as a check on the canvas. | Issue, validation, error |
| Not verified | The check could not run because something is unknown. Never a pass. | Unknown result, skipped |
| Not connected | A part or port nothing is on yet. A person may still be drawing it, so it's no fault and no question. | Unconnected, floating, open |
| Proposal | An agent's dismissal of an error. The error stays open until the person accepts or rejects it. | Pending, request |
| Stated by agent | A fact, a condition or a length an agent said. It counts as stated, not as a part's own sourced fact. The app says "Stated by agent" and "Dismissed by agent". | AI, assistant, bot |
| Suggestion | A proposed wire size or fuse rating, with its working shown. | Recommendation, auto-size |
| Condition | Something a person states about how a connection runs, such as how it's laid or how warm it gets. A pack's domain describes them. One can hold for the whole project. | Setting, environment |
| Simulate | Turn loads on and off and see current and flow. | Run, test mode |
| Guide | The in-app documentation: formulas, methods and links to sources, readable offline. Every formula has a stable ID that checks and suggestions link to. | Help desk, docs, wiki |
| Budget | What the parts list costs: known total, bought so far, and whether the total is complete. | Costs |

## The main gestures

- `+` or `A`, then a part: it joins the parts list and is on the canvas at once, beside what's selected or was placed last, along the way the system runs. Dragging it out of the panel chooses the spot first.
- `List only` on a part in the add panel: the part joins the parts list and is not placed.
- Drag from the Parts list onto a canvas: the part is placed.
- Drag straight from one port to another, with nothing picked up: the fastest way and the default. Only ports that can connect stay lit. The new connection takes the kind from its ports and starts undecided, and a chip beside it offers what fits best. Ignoring it is fine.
- Let go of a connection on empty canvas: the add panel opens there, and what's picked lands connected.
- Press a cable or hose in the sidebar to select all the connections drawn in it.
- Pick up a roll by its spool in the sidebar and roll it out from port to port: the same connection, with the material chosen first. Use it when you know what you want.
