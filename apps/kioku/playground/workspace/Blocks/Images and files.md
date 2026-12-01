---
icon: 🖼️
---
![A drawn sunrise](Images%20and%20files/sunrise.svg "A caption under the image")

![A drawn hill](Images%20and%20files/hill.svg) {width=320}

![Aligned left](Images%20and%20files/hill.svg "Aligned left") {align=left width=240}

![Aligned right](Images%20and%20files/sunrise.svg "Aligned right") {align=right width=240}

::::columns
:::column
![In a column](Images%20and%20files/sunrise.svg)
:::

:::column
![In the other column](Images%20and%20files/hill.svg)
:::
::::

[Packing list.txt](Images%20and%20files/Packing%20list.txt)

[Prices.csv](Images%20and%20files/Prices.csv)

A PDF, shorter than its default, and a recording:

![Packing list.pdf](Images%20and%20files/Packing%20list.pdf "The list for the coast") {height=300}

![Morning chime.m4a](Images%20and%20files/Morning%20chime.m4a "Three notes")

A file with a caption, and a file linked by a path that isn't there:

[Prices.csv](Images%20and%20files/Prices.csv "Last year's prices")

[Gone.zip](Images%20and%20files/Gone.zip)

A bookmark with its image and icon, one whose page said nothing, and one with a caption:

```kioku-bookmark
url: https://en.wikipedia.org/wiki/The_Great_Wave_off_Kanagawa
title: The Great Wave off Kanagawa - Wikipedia
image: Images and files/en.wikipedia.org The_Great_Wave_off_Kanagawa.jpg
icon: Images and files/en.wikipedia.org.ico
```

```kioku-bookmark
url: https://example.com/notes/tides
```

```kioku-bookmark
url: https://en.wikipedia.org/wiki/Mount_Fuji
title: Mount Fuji - Wikipedia
description: Mount Fuji is an active stratovolcano on the Japanese island of Honshu, and the tallest peak in Japan.
icon: Images and files/en.wikipedia.org.ico
caption: Seen from the wave
```

A YouTube video with its poster, one without, a Spotify track, a map and a page framed as it is:

```kioku-embed
url: https://www.youtube.com/watch?v=aqz-KE-bpKQ
title: Big Buck Bunny 60fps 4K - Official Blender Foundation Short Film
image: Images and files/youtube.com aqz-KE-bpKQ.jpg
caption: Big Buck Bunny, © Blender Foundation, CC BY 3.0
```

```kioku-embed
url: https://vimeo.com/22439234
title: The Mountain
```

```kioku-embed
url: https://open.spotify.com/track/4uLU6hMCjMI75M1A2tKUQC
title: A song
```

```kioku-embed@1 {height=300}
url: https://www.google.com/maps/place/Kyoto+Station/@34.985,135.758,17z
title: Kyoto Station
```

```kioku-embed
url: https://example.com/
title: Example Domain
```

An empty image, file, bookmark and embed:

![]()

[]()

```kioku-bookmark
```

```kioku-embed
```
