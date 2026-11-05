# Adapted from PaSa agent_prompt.json (Apache-2.0, Copyright (c) 2024 Bytedance Ltd. and/or its affiliates).
# Changes: JSON outputs for general models; field-neutral wording (biomedicine and computer science);
# the source-specific query syntax hint is supplied by the caller.

GENERATE_QUERY = """Please generate some mutually exclusive queries in a list to search the relevant papers according to the User Query. Searching for survey papers would be better.
Each query is a short English keyword query (3-8 words) for a scholarly search engine; cover different aspects, synonyms and sub-problems instead of rephrasing the same query.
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
