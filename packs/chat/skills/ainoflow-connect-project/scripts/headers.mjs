#!/usr/bin/env node
// Prints the headers of this project's Ainoflow MCP connections: Claude Code (headersHelper) and Codex
// (http_headers_helper) run it on every connection, so the key stays in the account's private file and out of
// every configuration. Never run it where its output is shown.
//   node headers.mjs [label]
import { agentOf, projectLabel, requireKey } from './keyfile.mjs';

const stored = requireKey(projectLabel(process.argv[2]));
const agent = agentOf(stored);
const headers = { Authorization: `Bearer ${stored.key}` };
if (agent) headers['X-Agent'] = agent;
console.log(JSON.stringify(headers));
