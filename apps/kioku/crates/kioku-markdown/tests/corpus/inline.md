Colour [some text]{color=red} and [**bold** and `code`]{background=yellow} and
[outer [inner]{color=blue} text]{color=red}.

Not attributes: [text] alone, [text] {color=red} with a space, Costs {5}, [x]{a b},
\[escaped\]{color=red}, and [a link](https://example.com){.wide}.

Highlight ==marked text== and ==**bold** mark==.

Links: [[Page]], [[Folder/Page]], [[Page#Heading]], [[Page|label]],
[[Folder/Page#Heading|**rich** label]], ![[photo.png]] and [[#Same page heading]].

Code hides them: `[[Not a link]]` and `@2026-12-02`.

Dates: @2026-12-02, @2026-12-02T09:30, @2026-11-23/2026-11-29,
@2026-11-23T08:00/2026-11-29T18:00, (@2026-12-02), **@2026-12-03** and @{{date:iso}}.

Not dates: me@2026-12-02.com, @2026-02-30, @2026, @2026-12-02x, \@2026-12-02,
@2026-12-02/2026, x@2026-12-02 and @2026-12-02T25:00.

A date in a span [@2026-12-02]{color=red} and in a link [@2026-12-04](https://example.com).

Math: $x^2$, $$E = mc^2$$, but $5 and $10 stays text, and so does $ x $.

Entities next to syntax: &amp;[text]{color=red} and caf&eacute; @2026-12-05.
