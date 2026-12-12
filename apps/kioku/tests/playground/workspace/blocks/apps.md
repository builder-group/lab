---
title: Apps
icon: 🧩
---
Blocks from the workspace's apps, in `.kioku/apps/`. Each asks once on this device before it runs.

## Habits

Workout days of the daily tracking log. Click a day to check it.

```example.habits.heatmap@1
database: daily-tracking
habit: Workout
```

## Weather

```example.weather.forecast@1
place: Berlin
latitude: 52.52
longitude: 13.41
```

## Focus

Pick an action and focus on it; when the time is up, its minutes go into the action's Focus minutes.

```example.focus.timer@1
database: actions
minutes: 25
```

## Charts

The actions by status. Pick the chart, what it groups by and what it adds up in the block's Settings.

```example.charts.chart@1
database: actions
group: Status
```

## Form

A form that adds an action.

```example.form.form@1
database: actions
fields: [Priority, Due]
```

## Today

The actions due and today's habits, from two databases.

```example.today.today@1
databases:
  tasks: actions
  days: daily-tracking
habits: [Workout, Read]
```

## Feeds

The newest items of the reading list its Pull feeds job keeps, every hour while Kioku is open. Pick its reading list, or make one from the app's template, on the app's page in Settings › Apps, which the block and the job share.

```example.feeds.latest@1
```

## GitHub

Your open pull requests. It asks for a token on the app's page, which stays on this device.

```example.github.pulls@1
```

## Repeat

Repeat has no block: once allowed and connected to a tasks database on its page, it makes the next task when you check a repeating one done.

## A block of a missing app

```example.tasks.board@1
database: projects
```
