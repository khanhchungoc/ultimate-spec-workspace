# RoomFlow as an AI-DLC project

This is sample content in the AWS AI-DLC v2 layout. It is an example, not an official page of AI-DLC. RoomFlow is an invented app to book meeting rooms.

> You can change every file. A page reload brings the original files back.

## Try these steps

1. Select **Specs** in the sidebar. Each intent is an epic, and each unit of work is a feature.
2. Open the [booking stories](aidlc/spaces/default/intents/261001-room-booking/inception/user-stories/stories.md).
3. Open the [unit story map](aidlc/spaces/default/intents/261001-room-booking/inception/units-generation/unit-of-work-story-map.md).
4. Open the [booking logic](aidlc/spaces/default/intents/261001-room-booking/construction/u2-booking/functional-design/business-logic-model.md) to see its diagram.

## Folder layout

| Folder or file | What it holds |
|---|---|
| `aidlc/spaces/default/memory/` | Rules of the organization, team and project |
| `aidlc/spaces/default/intents/intents.json` | The list of intents and their status |
| `aidlc/spaces/default/intents/<date>-<name>/` | One piece of work: state, inception and construction documents |

AI-DLC records progress for stages, not for each story. For this reason the stories of a running intent show under **Open**. The `room-catalog` intent is `complete`, so its stories show under **Done**. A `memory.md` diary gives no card.

## Learn more and use your own files

- Public repository: [awslabs/aidlc-workflows](https://github.com/awslabs/aidlc-workflows)
- In the browser: open the [web app](https://khanhchungoc.github.io/ultimate-spec-workspace/) in Chrome or Edge and select your project folder. Your files stay on your computer.
- In VS Code: install [Ultimate Spec Explorer](https://marketplace.visualstudio.com/items?itemName=KhanhChu.ultimate-spec-browser).
