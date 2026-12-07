---
title: "Edit and Review a Specification"
type: "user_story"
id: "US-02"
epic: "EP-02"
story_key: "SPEC-201"
status: "Ready"
owner: "Business Analysis"
jira_key: "SPEC-201"
version: "1.0.0"
last_updated: "2026-12-07"
priority: "Must"
story_points: 8
depends_on: []
reviewers:
  - "Product Owner"
  - "QA Automation Guild"
tags: [test-fixture, user-story, editing, review, diffs]
---

# Edit and Review a Specification

As a business analyst,  
I want to edit a specification and review its changes,  
so that I can update requirements while keeping unrelated content intact.

## Acceptance Criteria

```gherkin
Feature: Edit and review a specification
  As a business analyst
  I want to make and review focused edits
  So that approved changes can be saved without disturbing the rest of the document

  Background:
    Given the specification "specs/payments/checkout.md" contains:
      | section        | text                           |
      | Refund policy  | Refunds are available in 30 days |
      | Chargebacks    | Preserve the existing wording    |

  Scenario Outline: Save an edited requirement
    Given I edit the "<section>" section
    When I replace its text with "<new_text>"
    And I save the specification
    Then the saved section contains "<new_text>"
    And the "<unchanged_section>" section remains unchanged

    Examples:
      | section       | new_text                              | unchanged_section |
      | Refund policy | Refunds are available within 45 days  | Chargebacks       |
      | Refund policy | Refunds require proof of purchase     | Chargebacks       |

  Scenario: Review and reject an unwanted change
    Given a saved edit is shown as a proposed change
    When I reject the change
    Then the original text is restored
    And the change is no longer listed as pending

  Scenario: Preserve Markdown table pipes during an edit
    Given a table cell contains the literal text "Card \| Bank transfer"
    When I edit and save a different cell in the same table
    Then the literal pipe remains part of the original cell text
    And the table still has the same number of columns
```
