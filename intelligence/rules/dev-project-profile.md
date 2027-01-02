# Project Profile

> Filled from the repository for the intelligence-dev-packs `core` pack. Skills resolve each value in order: this
> profile, then auto-detection, then asking once. Plain `key: value` lines only.

## Branching

- default_branch: main              <!-- detected: origin/HEAD -> origin/main -->
- integration_branch: none          <!-- trunk-based on main -->
- branch_prefixes: feature/, bugfix/, hotfix/
- update_strategy: merge
- conflict_skill: git-resolve-conflicts
- protected_branches: main          <!-- every change lands through a pull request the owner merges -->
- direct_lane: none                 <!-- nothing is pushed straight to main -->

## Commits

- commit_style: pack-default        <!-- one line, capital first letter, past tense, no prefixes -->
- reference_ids: none
- artifact_language: english        <!-- everything in the repository is English; see source-language-english -->
- regenerate: intelligence sync     <!-- AGENTS.md and the client folders are rendered from packs/ and intelligence/ -->

## Verification

- typecheck: none                   <!-- plain JavaScript scripts and Markdown -->
- lint: none
- test: npm test                    <!-- scripts/check-repo.mjs, then node --test over every *.test.mjs -->
- verify: npm run verify            <!-- the core pack's verify-runner over scripts/gates.mjs; CI runs the same on Ubuntu and Windows -->
- coverage_gate: none
- verify_section: Manual Verification
- qa_env: local                     <!-- a package of rules and skills: steps run in a checkout or an empty project -->
- app_run: none
- app_url: none
- code_review_skill: auto
- qa_checks: auto
- digest_exclude: none

## Workspace

- handoff_dir: auto
- secrets_file: none                <!-- no credentials in the repository: keys live only in ~/.config/ainoflow -->

## Delivery flow

- flow_intake: auto
- flow_implement: auto
- flow_approvals: per-gate
- worktree_policy: auto
- worktree_root: auto
- worktree_create: none
- worktree_remove: none
- flow_queue: none
- to_base_command: none

## Pull requests

- cli: gh                           <!-- detected: origin is github.com/ainoflow/ainoflow-skills -->
- pr_target: auto
- merge_method: squash              <!-- the owner merges; one pull request is one change in main -->
- pr_template: auto                 <!-- .github/PULL_REQUEST_TEMPLATE.md -->
- pr_risk_size: off
- pr_size_thresholds: small <= 5 files & 50 lines; large >= 20 files or 400 lines; else medium
- pr_risk_globs: none
- pr_success_factors: ai:verified, ai:reviewed
- max_pr_rounds: 3
- draft_ready: finalize
- delete_local_branch: true
- delete_remote_branch: false
- post_merge: none

## Releases

<!-- The package @ainoflow/skills is released as a Git tag of this repository, which the Intelligence CLI resolves
     (index.yaml); nothing is published to npm from here. -->
- release_flow: tag-on-default
- release_cut: release-pr           <!-- release/x.y.z branch -> pull request -> merge -> the owner tags the merge commit -->
- release_review: pr-section: Deployment notes
- manual_apply_globs: none
- drift_check: none
- changelog: continuous             <!-- every change adds a line under ## [Unreleased]; a release turns it into ## [x.y.z] -->
- release_docs: none
- release_artifact: github-release  <!-- a GitHub Release with the changelog section as its notes -->
- release_notes: changelog-section
- tagger: maintainer                <!-- only the owner sets v* tags and publishes releases -->
- version_source: changelog
- tag_format: vX.Y.Z

## Documentation

<!-- docs/specs/integration.md is the contract of the package and of the ainoflow command that
     ainoflow/ainoflow-cli implements; it is a behaviour document, kept as features_dir. Change specs go to
     docs/todo and are archived to docs/changes. -->
- specs_dir: docs/todo
- spec_folder: date-id
- spec_active_dirs: none
- spec_archive_dirs: docs/changes
- spec_archive: move
- spec_grouping: year-quarter
- spec_min_level: none              <!-- a change below the spec threshold keeps its plan in its pull request body -->
- execution_mode: supervised
- approval: implicit
- execute_through: none
- spec_checks: none
- features_dir: docs/specs
- rules_dir: none
- decisions_dir: docs/decisions
- adr_naming: numbered              <!-- the existing 0001-<slug>.md convention -->
- decision_lifecycle: log           <!-- a record is written as accepted; its pull request proposes it and the merge accepts it -->
- defect_log: tracker

## Operator

<!-- The operator-development pack's keys; a key left out takes its default. The discovery command is taken from
     operator/ of ainova-systems/intelligence, as ainoflow/ainoflow-cli does, since no pack ships one. -->
- operator_config: operator/development.json
- operator_discover: node operator/discover.mjs
- forge_cli: OPERATOR_CONFIG=operator/development.json node .intelligence/packages/@ainova-systems/operator-development/skills/operator-contract/scripts/forge-github.mjs
- flow_plan: spec-plan

## Tracker

- tracker: github
- tracker_cli: gh
- tracker_item_ref: #123
- tracker_writes: none
