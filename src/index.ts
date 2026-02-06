#!/usr/bin/env node

import * as fs from "fs";
import * as path from "path";
import ignore, { Ignore } from "ignore";

const MAX_FILES = 200;
const DEFAULT_IGNORE = ["node_modules"];
const EXTENSIONS = new Set([".js", ".ts", ".jsx", ".tsx", ".mjs", ".cjs", ".mts", ".cts"]);

function parseArgs(argv: string[]): { targetDir: string; force: boolean; dryRun: boolean } {
  const args = argv.slice(2);
  let force = false;
  let dryRun = false;
  let targetDir = ".";

  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === "-f" || arg === "--force") {
      force = true;
    } else if (arg === "--dry-run") {
      dryRun = true;
    } else if (arg === "-h" || arg === "--help") {
      printHelp();
      process.exit(0);
    } else if (!arg.startsWith("-")) {
      targetDir = arg;
    } else {
      console.error(`Unknown flag: ${arg}`);
      printHelp();
      process.exit(1);
    }
  }

  return { targetDir: path.resolve(targetDir), force, dryRun };
}

function printHelp(): void {
  console.log(`
removecomment - Remove all comments from JS/TS files recursively

Usage:
  removecomment [directory] [options]

Arguments:
  directory          Target directory (default: current directory)

Options:
  -f, --force        Process more than ${MAX_FILES} files (default limit: ${MAX_FILES})
  --dry-run          Show which files would be processed without modifying them
  -h, --help         Show this help message

Details:
  - Removes single-line (//) and multi-line (/* */) comments
  - Preserves strings, template literals, and regex literals
  - Only processes: .js .ts .jsx .tsx .mjs .cjs .mts .cts
  - Ignores node_modules by default
  - Respects .gitignore rules
  - File limit: ${MAX_FILES} (use -f to override)
`);
}

function loadGitignore(dir: string): Ignore {
  const ig = ignore();
  ig.add(DEFAULT_IGNORE);

  let current = dir;
  const gitignoreFiles: string[] = [];

  // Walk up to find all .gitignore files up to git root
  while (true) {
    const gitignorePath = path.join(current, ".gitignore");
    if (fs.existsSync(gitignorePath)) {
      gitignoreFiles.unshift(gitignorePath);
    }
    const parent = path.dirname(current);
    if (parent === current) break;
    // Stop at git root
    if (fs.existsSync(path.join(current, ".git"))) break;
    current = parent;
  }

  for (const file of gitignoreFiles) {
    const content = fs.readFileSync(file, "utf-8");
    ig.add(content);
  }

  return ig;
}

function collectFiles(dir: string, ig: Ignore, base: string): string[] {
  const results: string[] = [];
  let entries: fs.Dirent[];

  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return results;
  }

  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name);
    const relativePath = path.relative(base, fullPath);

    if (entry.isDirectory()) {
      if (ig.ignores(relativePath + "/")) continue;
      results.push(...collectFiles(fullPath, ig, base));
    } else if (entry.isFile()) {
      if (ig.ignores(relativePath)) continue;
      if (EXTENSIONS.has(path.extname(entry.name))) {
        results.push(fullPath);
      }
    }
  }

  return results;
}

function removeComments(source: string): string {
  let result = "";
  let i = 0;
  const len = source.length;

  while (i < len) {
    const ch = source[i];
    const next = i + 1 < len ? source[i + 1] : "";

    // Single-line comment
    if (ch === "/" && next === "/") {
      // Check if previous non-whitespace context suggests regex division
      // Skip until end of line
      while (i < len && source[i] !== "\n") {
        i++;
      }
      // Trim trailing whitespace on the line before the comment was removed
      // but keep the newline
      const lastNewline = result.lastIndexOf("\n");
      const currentLine = result.substring(lastNewline + 1);
      if (currentLine.trim() === "") {
        // The entire line was just a comment — remove the blank line
        result = result.substring(0, lastNewline + 1);
        // Skip the newline too
        if (i < len && source[i] === "\n") {
          i++;
        }
      } else {
        // There was code before the comment — trim trailing spaces
        result = result.substring(0, lastNewline + 1) + currentLine.trimEnd();
        // Keep the newline
      }
      continue;
    }

    // Multi-line comment
    if (ch === "/" && next === "*") {
      const startLineIdx = result.lastIndexOf("\n");
      const lineBeforeComment = result.substring(startLineIdx + 1);
      const commentStart = i;
      i += 2;
      while (i < len) {
        if (source[i] === "*" && i + 1 < len && source[i + 1] === "/") {
          i += 2;
          break;
        }
        i++;
      }

      // Check if the comment spans lines
      const commentText = source.substring(commentStart, i);
      const commentHasNewlines = commentText.includes("\n");

      if (lineBeforeComment.trim() === "") {
        // Comment was on its own line(s)
        result = result.substring(0, startLineIdx + 1);
        // Skip any trailing whitespace/newline after the closing */
        if (commentHasNewlines) {
          while (i < len && (source[i] === " " || source[i] === "\t")) i++;
          if (i < len && source[i] === "\n") i++;
        }
      }
      // else: inline comment — just skip it, code before stays
      continue;
    }

    // Double-quoted string
    if (ch === '"') {
      result += ch;
      i++;
      while (i < len) {
        const c = source[i];
        result += c;
        if (c === "\\") {
          i++;
          if (i < len) {
            result += source[i];
            i++;
          }
          continue;
        }
        if (c === '"') {
          i++;
          break;
        }
        i++;
      }
      continue;
    }

    // Single-quoted string
    if (ch === "'") {
      result += ch;
      i++;
      while (i < len) {
        const c = source[i];
        result += c;
        if (c === "\\") {
          i++;
          if (i < len) {
            result += source[i];
            i++;
          }
          continue;
        }
        if (c === "'") {
          i++;
          break;
        }
        i++;
      }
      continue;
    }

    // Template literal
    if (ch === "`") {
      result += ch;
      i++;
      let depth = 0;
      while (i < len) {
        const c = source[i];
        if (c === "\\" && i + 1 < len) {
          result += c;
          result += source[i + 1];
          i += 2;
          continue;
        }
        if (c === "$" && i + 1 < len && source[i + 1] === "{") {
          result += c;
          result += source[i + 1];
          i += 2;
          depth++;
          continue;
        }
        if (c === "}" && depth > 0) {
          result += c;
          i++;
          depth--;
          continue;
        }
        if (c === "`" && depth === 0) {
          result += c;
          i++;
          break;
        }
        result += c;
        i++;
      }
      continue;
    }

    // Regex literal — detect via preceding context
    if (ch === "/") {
      if (isRegexContext(result)) {
        result += ch;
        i++;
        while (i < len) {
          const c = source[i];
          if (c === "\\") {
            result += c;
            i++;
            if (i < len) {
              result += source[i];
              i++;
            }
            continue;
          }
          if (c === "[") {
            result += c;
            i++;
            while (i < len && source[i] !== "]") {
              if (source[i] === "\\") {
                result += source[i];
                i++;
                if (i < len) {
                  result += source[i];
                  i++;
                }
                continue;
              }
              result += source[i];
              i++;
            }
            if (i < len) {
              result += source[i]; // ]
              i++;
            }
            continue;
          }
          if (c === "/") {
            result += c;
            i++;
            // Consume flags
            while (i < len && /[gimsuy]/.test(source[i])) {
              result += source[i];
              i++;
            }
            break;
          }
          if (c === "\n") break; // unterminated regex — bail
          result += c;
          i++;
        }
        continue;
      }
    }

    result += ch;
    i++;
  }

  // Clean up lines that became blank (only whitespace)
  const lines = result.split("\n");
  const cleaned: string[] = [];
  let consecutive_blank = 0;
  for (const line of lines) {
    if (line.trim() === "") {
      consecutive_blank++;
      if (consecutive_blank <= 1) {
        cleaned.push("");
      }
    } else {
      consecutive_blank = 0;
      cleaned.push(line);
    }
  }

  // Remove leading/trailing blank lines but preserve final newline
  let start = 0;
  while (start < cleaned.length && cleaned[start].trim() === "") start++;
  let end = cleaned.length - 1;
  while (end > start && cleaned[end].trim() === "") end--;

  const final = cleaned.slice(start, end + 1).join("\n");
  return final.length > 0 ? final + "\n" : "";
}

function isRegexContext(preceding: string): boolean {
  // Walk backwards from end of `preceding` to find the last meaningful token
  const trimmed = preceding.trimEnd();
  if (trimmed.length === 0) return true;

  const last = trimmed[trimmed.length - 1];

  // After these characters, `/` starts a regex
  const regexPreceding = new Set([
    "=", "(", "[", "!", "&", "|", "?", ":", ";", ",", "{", "}", "~", "^", "+", "-", "*", "%",
    "\n",
  ]);

  if (regexPreceding.has(last)) return true;

  // Check for keywords like return, typeof, void, delete, throw, new, in, instanceof, case
  const keywords = [
    "return", "typeof", "void", "delete", "throw", "new", "in", "instanceof", "case", "of",
    "yield", "await", "export", "default",
  ];

  for (const kw of keywords) {
    if (trimmed.endsWith(kw)) {
      const before = trimmed.length - kw.length;
      if (before === 0 || /\W/.test(trimmed[before - 1])) {
        return true;
      }
    }
  }

  return false;
}

function main(): void {
  const { targetDir, force, dryRun } = parseArgs(process.argv);

  if (!fs.existsSync(targetDir)) {
    console.error(`Error: directory "${targetDir}" does not exist.`);
    process.exit(1);
  }

  const ig = loadGitignore(targetDir);
  const files = collectFiles(targetDir, ig, targetDir);

  if (files.length === 0) {
    console.log("No JS/TS files found.");
    return;
  }

  if (files.length > MAX_FILES && !force) {
    console.error(
      `Found ${files.length} files, which exceeds the limit of ${MAX_FILES}.\n` +
      `Use -f or --force to process all files.`
    );
    process.exit(1);
  }

  console.log(`Found ${files.length} file(s) to process.`);

  if (dryRun) {
    for (const file of files) {
      console.log(`  ${path.relative(targetDir, file)}`);
    }
    console.log("\nDry run complete. No files were modified.");
    return;
  }

  let modified = 0;

  for (const file of files) {
    const original = fs.readFileSync(file, "utf-8");
    const cleaned = removeComments(original);

    if (cleaned !== original) {
      fs.writeFileSync(file, cleaned, "utf-8");
      modified++;
      console.log(`  Cleaned: ${path.relative(targetDir, file)}`);
    }
  }

  console.log(`\nDone. ${modified} file(s) modified out of ${files.length} processed.`);
}

main();
