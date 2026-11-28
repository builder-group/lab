Directives nest when each outer fence is longer than the fences inside it, as code fences do. A closing fence
closes the outermost open directive whose opening fence is no longer than it, with everything inside.

Same length: the first `:::` closes A and B with it, so "More of A" lands after A, and the second `:::` names no
directive and stays text.

:::toggle A
:::toggle B
Deep
:::
More of A
:::

After

The inner fence longer than the outer one: `::::` closes the outer `:::columns` too, and the last `:::` is text.

:::columns
::::column
Left
::::
:::

A fence without a name is text, not a directive:

::: not a name

:::

:::toggle Unclosed at the end
runs to the end of the page
