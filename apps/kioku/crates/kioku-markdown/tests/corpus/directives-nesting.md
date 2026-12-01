Containers nest by their colons. A closing line closes the innermost open container with exactly as many colons,
with everything open inside it, else the outermost with fewer.

Same count: the first `:::` closes B, so "More of A" stays in A, and the second `:::` closes A.

:::toggle A
:::toggle B
Deep
:::
More of A
:::

After

The inner line longer than the outer one: `::::` closes the column and `:::` the columns.

:::columns
::::column
Left
::::
:::

One space between the colons and the identity is read too, so this is a container `not` titled "a name":

::: not a name

:::

:::toggle Unclosed at the end
runs to the end of the page
