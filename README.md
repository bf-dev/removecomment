# removecomment

CLI tool that recursively removes all single-line (`//`) and multi-line (`/* */`) comments from JavaScript and TypeScript files.

## Features

- Removes single-line and multi-line comments
- Preserves strings, template literals, and regex literals
- Respects `.gitignore` rules
- Ignores `node_modules` by default
- 200 file limit by default (override with `-f`)
- Supports `.js`, `.ts`, `.jsx`, `.tsx`, `.mjs`, `.cjs`, `.mts`, `.cts`

## Installation

```bash
npm install -g removecomment
```

Or clone and link locally:

```bash
git clone https://github.com/bfdev/removecomment.git
cd removecomment
npm install
npm run build
npm link
```

## Usage

```bash
# Remove comments in current directory
removecomment

# Remove comments in a specific directory
removecomment ./src

# Force process more than 200 files
removecomment -f

# Preview which files would be processed
removecomment --dry-run

# Show help
removecomment --help
```

## Options

| Flag | Description |
|------|-------------|
| `-f`, `--force` | Process more than 200 files |
| `--dry-run` | List files without modifying them |
| `-h`, `--help` | Show help message |

## How It Works

The tool uses a character-by-character state machine parser that:

1. Detects and skips string literals (`"..."`, `'...'`, `` `...` ``)
2. Detects and skips regex literals (`/.../`)
3. Strips single-line comments (`// ...`)
4. Strips multi-line comments (`/* ... */`)
5. Cleans up resulting blank lines

This approach avoids false positives like URLs in strings (`"https://example.com"`) being treated as comments.
