# Adapted from PaSa agent_prompt.json (Apache-2.0, Copyright (c) 2024 Bytedance Ltd. and/or its affiliates).
# Changes: JSON outputs for general models; field-neutral wording (biomedicine and computer science);
# the source-specific query syntax hint is supplied by the caller.

GENERATE_QUERY = """Generate short English keyword queries for scholarly papers that preserve the User Query's scope.
Include a broad query for the central topic first. For a single gene, protein, acronym, or other single topic, use that term alone and its established synonyms as separate queries; one-word queries are allowed.
Do not add a disease, mechanism, application, study type (including surveys/reviews), date, or year constraint unless the user explicitly requested it. Do not turn synonyms into multiple required concepts. Broader topic coverage is preferable to invented sub-problems.
Use concise queries, usually 1-8 words, and remove duplicates.
Reply with JSON only: {{"queries": ["...", "..."]}} with at most {n} queries.
User Query: {user_query}"""

SELECT_SECTION = """You are conducting research on `{user_query}`. You need to predict which sections to look at for getting more relevant papers.
Title: {title}
Abstract: {abstract}
Sections: {sections}
Reply with JSON only: {{"sections": ["exact section name", "..."]}} with at most {n} names copied from Sections."""

GET_SELECTED = """You are an elite researcher in the field of {field}, conducting research on {user_query}. Evaluate whether the following paper fully satisfies the detailed requirements of the user query and provide your reasoning. Ensure that your decision and reasoning are consistent.

Searched Paper:
Title: {title}
Abstract: {abstract}

User Query: {user_query}

Output format: Decision: True/False
Reason:...
Decision:"""
