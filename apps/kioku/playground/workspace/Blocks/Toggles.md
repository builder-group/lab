---
title: Toggles
icon: ▶️
---
:::toggle A toggle
The text inside the toggle.
:::

:::toggle An empty toggle
:::

::::toggle An outer toggle
Text in the outer toggle.

:::toggle An inner toggle
Text in the inner toggle.
:::
::::

:::::toggle Three levels deep
::::toggle Second level
:::toggle Third level
The deepest text.
:::
::::
:::::

:::toggle A toggle holding other blocks
- A bullet
- [ ] A to-do

```js
console.log('code in a toggle');
```

> [!note] A callout in a toggle
:::

:::toggle A purple toggle {color=purple}
Its title takes the color.
:::

:::toggle A toggle on a gray background {background=gray}
Its title has the background.
:::

<details><summary>An HTML toggle</summary>

Other tools write these; Kioku shows them as their source.

</details>
