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

## A block of a missing app

```example.tasks.board@1
database: projects
```
