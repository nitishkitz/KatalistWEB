# GitHub repositories for installing skills in Codex

## Restore the KatalistWeb skill collection

The [KatalistWeb dev branch](https://github.com/nitishkitz/KatalistWEB/tree/dev/.agents/skills) is the closest GitHub source for this workspace's collection. The locally recorded `origin/dev` contains 270 skill definitions that match the corresponding workspace `SKILL.md` files byte for byte. `mobbin-ux` is the one extra workspace definition. The live branch could not be checked from this environment.

Run this in the target project on a machine with GitHub access. The command copies complete skill folders, including their supporting files, and preserves existing destination files. [Codex skill locations](https://learn.chatgpt.com/docs/build-skills#where-codex-loads-local-skills)

```sh
(
  set -e
  skills_checkout=$(mktemp -d)
  trap 'rm -rf "$skills_checkout"' EXIT
  git clone --depth 1 --branch dev https://github.com/nitishkitz/KatalistWEB.git "$skills_checkout/repo"
  mkdir -p .agents/skills
  cp -Rn "$skills_checkout/repo/.agents/skills/." .agents/skills/
)
```

For skills shared across projects, use `$HOME/.agents/skills` as the destination in both commands. For an exact transfer of the current workspace's 271 skills, copy this project's full `.agents/skills` directory to the target instead. [Codex skill locations](https://learn.chatgpt.com/docs/build-skills#where-codex-loads-local-skills)

## Install from public upstream repositories

Run `npx skills add OWNER/REPO -a codex` in the target project and select the skills you want. Append `-g` for a user-wide installation. The installer requires Node.js 22.20 or later. The public repositories track their current upstream versions, so their contents can differ from the KatalistWeb snapshot. [Skills CLI](https://github.com/vercel-labs/skills)

| GitHub repository | Skills |
| --- | --- |
| [MengTo/Skills](https://github.com/MengTo/Skills) | Web design, animation, Three.js, and game development |
| [emilkowalski/skills](https://github.com/emilkowalski/skills) | Design engineering, animation, and interface polish |
| [jakubkrehel/skills](https://github.com/jakubkrehel/skills) | Interface critique, accessibility, layout, typography, and UX writing |
| [Owl-Listener/designer-skills](https://github.com/Owl-Listener/designer-skills) | UX research, design systems, interaction, and delivery |
| [ConardLi/garden-skills](https://github.com/ConardLi/garden-skills) | Web design, image generation, and knowledge retrieval |
| [elayadesign/ai-design-skills](https://github.com/elayadesign/ai-design-skills) | Landing page design |
| [codeswithroh/tastemaker](https://github.com/codeswithroh/tastemaker) | Reference-driven UI design. See the upstream README for its runtime setup. |
| [openai/skills](https://github.com/openai/skills) | OpenAI's skill catalog. Use `$skill-installer` in Codex to select a curated skill. |
| [obra/superpowers](https://github.com/obra/superpowers) | Development workflow skills. Install Superpowers through **Plugins** in the Codex sidebar. |

For example:

```sh
npx skills add MengTo/Skills -a codex
npx skills add emilkowalski/skills -a codex
npx skills add jakubkrehel/skills --skill better-interface -a codex
```

For custom local skills, transfer their complete folders from the current installation. For plugin-backed skills, install the corresponding plugins and connect any required accounts on the destination Codex setup. See the [local inventory](local.md) and [plugin inventory](plugins.md) for names. [Codex skill and plugin setup](https://learn.chatgpt.com/docs/build-skills)
