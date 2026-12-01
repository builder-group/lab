Containers nest by their colons. A closing line closes the outermost open container with as many colons or fewer,
with everything open inside it.

Same count: the first `:::` closes A and B, so "More of A" follows A, and the second `:::` closes nothing.

:::toggle A
:::toggle B
Deep
:::
More of A
:::

After

The inner line longer than the outer one: `::::` closes the columns and the column, and `:::` closes nothing.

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
