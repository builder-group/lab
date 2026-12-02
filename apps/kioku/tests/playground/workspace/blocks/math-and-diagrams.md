---
title: Math and diagrams
icon: 🧮
---
Inline math: $a^2 + b^2 = c^2$, and $$\sum_{i=1}^{n} i = \frac{n(n+1)}{2}$$ written with double signs.

$$
E = mc^2
$$

$$
\begin{pmatrix} a & b \\ c & d \end{pmatrix}
\begin{pmatrix} x \\ y \end{pmatrix}
=
\begin{pmatrix} ax + by \\ cx + dy \end{pmatrix}
$$

$$
\begin{aligned}
f(x) &= (x + 1)^2 \\
     &= x^2 + 2x + 1
\end{aligned}
$$

```mermaid
flowchart LR
  Idea --> Draft --> Review --> Done
  Review -->|changes| Draft
```

```mermaid
sequenceDiagram
  participant Person
  participant Kioku
  Person->>Kioku: Type a line
  Kioku-->>Person: Saved
```
