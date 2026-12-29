# Use Claude with Pulse

The connector lets your own Claude work with your Pulse data. It can work out the food in meal photos you took in Pulse, log, correct and delete meals, workouts and water from a chat, record your weight, and answer questions about your data. Pulse never calls Claude itself: the work happens in your Claude chat, on your Claude plan.

## What you need

- A Claude account. No API key.
- A Pulse account on [pulse-healthapp.vercel.app](https://pulse-healthapp.vercel.app). The demo can't connect.

## Connect

1. In [claude.ai](https://claude.ai), open **Customize → Connectors**, then **Add → Add custom connector**.
2. Name it `Pulse` and enter this URL: `https://pulse-healthapp.vercel.app/api/mcp`
3. Leave the OAuth client fields empty. Continue or add, keeping any settings Claude detected.
4. Press **Connect**.
5. Sign in to Pulse if asked, then **Approve**.

The same address is in Pulse under **Profile → Connect Claude**, with a copy button.

Claude's menus change from time to time; see Anthropic's [guide to custom connectors](https://claude.com/docs/connectors/custom/add-unlisted). On the Free plan you can add one custom connector. On Team and Enterprise plans an Owner has to add it first.

## Use it

Turn on the Pulse connector in a chat, then ask:

- "Process my new Pulse photos"
- "Log 2 rotis and dal for lunch"
- "How was my sleep this week?"
- "Swap the rice in today's lunch for quinoa"
- "Delete the snack I logged twice"

In Pulse, Coach handles quick logs itself. For anything it isn't sure about it shows **Let Claude do this** or **Ask Claude this**, and **Send to Claude instead** appears while you type. Each copies your message and opens Claude: paste it there. Changes show up in Pulse when you go back to it.

For photos: take one in Pulse (it waits under **Fuel**, up to 20 at a time), then ask Claude to process them. The saved meal appears in Pulse with "Added by Claude".

Nutrition worked out from a photo or a description is an estimate. Portions and hidden ingredients such as oil are easy to get wrong, so check the numbers.

## Permissions

In Claude's settings for the connector, keep the tools that write (saving, logging, editing and deleting) on **ask before using**, so you see each change before it happens.

| Claude can | Claude can't |
| --- | --- |
| Read your meals, workouts, water, weight, health readings, targets and training plan | See your password, or your Google Health or Apple Health keys |
| See photos that are waiting | See a photo again after its meal is saved |
| Add meals, workouts and water | Change your settings, targets or plan |
| Edit and delete meals and workouts, and correct a day's water | Delete a weigh-in |
| Record a weight, replacing that day's weigh-in | Change a workout you have in progress |

Pulse accepts up to 60 tool calls a minute and 1,000 a day.

## Turn it off

In Pulse, open **Profile → Claude is connected**:

- **Claude can add entries** off: Claude can only read.
- **Claude can edit and delete entries** off: Claude can add, but not change what's there. If you connected before this existed, it starts off.
- **Claude can read Pulse** off: Claude can do nothing with your data.
- **Disconnect Claude**: ends every connection. Entries already added stay.

You can also remove the connector in claude.ai. Photos still waiting stay in Pulse until you remove them under **Fuel**.

## Privacy

- The web app shrinks each photo before upload, which also strips its location and camera data.
- The image is erased from Pulse once its meal is saved.
- The activity log records which tool ran, when and whether it worked, never what was asked or returned. It is kept for about 30 days.
- What Claude reads or is shown becomes part of your Claude conversation, and is handled under your Claude account's privacy settings.

## Troubleshooting

| Problem | What to do |
| --- | --- |
| Claude doesn't use Pulse | Check the connector is turned on for that chat, and name Pulse in your message. |
| "The user has turned Claude access off" or can't add entries | Turn the switch back on under **Profile → Claude is connected**. |
| Claude says it can't edit or delete | Turn on **Claude can edit and delete entries** under **Profile → Claude is connected**. If Claude doesn't have the tools at all, disconnect Pulse in claude.ai and connect it again. |
| Claude asks you to connect again | Press **Connect** and approve again. This happens after you disconnect, or after about 60 days without use. |
| Connecting fails | Check the URL ends in `/api/mcp` and the OAuth client fields are empty, then remove the connector and add it again. |
| A new entry isn't in Pulse | Return to the app while online and give it a few seconds. |
| Dates or times are off | Open the Claude screen in Pulse once, so it learns your time zone, then try again. |
