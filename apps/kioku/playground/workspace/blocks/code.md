---
title: Code
icon: 💻
---
```ts
export function greet(name: string): string {
	return `Hello, ${name}`;
}
```

```rust
fn main() {
    let steps = vec!["walk", "look", "write"];
    for step in &steps {
        println!("{step}");
    }
}
```

```python
def fibonacci(n: int) -> list[int]:
    numbers = [0, 1]
    while len(numbers) < n:
        numbers.append(numbers[-1] + numbers[-2])
    return numbers[:n]
```

```yaml
$kioku: database@1
properties:
  - name: Status
    type: status
```

```json
{ "name": "playground", "rows": 1500, "made_up": true }
```

```sh
pnpm --filter @repo/kioku dev:web
```

```sql
SELECT title, quantity FROM inventory WHERE quantity < 10 ORDER BY title;
```

```css
.card {
	border-radius: 6px;
}
```

```html
<p class="note">An HTML snippet</p>
```

```
A fence without a language.
```

```text
A plain text fence with a line long enough to scroll sideways rather than wrap, so the code block's horizontal scrolling can be checked at the page's usual width.
```

    An indented code block,
    four spaces in.

~~~go
// A fence written with tildes
package main
~~~

````md
```js
// A fence inside a longer fence
```
````
