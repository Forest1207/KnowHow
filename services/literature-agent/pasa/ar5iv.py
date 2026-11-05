# Copyright (c) 2024 Bytedance Ltd. and/or its affiliates
# Licensed under the Apache License, Version 2.0. See LICENSE in this folder.
# Modified by KnowHow: parsing only (no requests), html.parser/lxml fallback, cleaner
# reference titles, and section text kept for full-text evidence.
import re
import bs4

CITE = r"~\\cite\{(.*?)\}"


def parse_metadata(metas):
    metas = [item.replace('\n', ' ') for item in metas]
    meta_string = ' '.join(metas)
    authors, title, journal = "", "", ""
    if len(metas) == 3:
        authors, title, journal = metas
    else:
        meta_string = re.sub(r'\.\s\d{4}[a-z]?\.', '.', meta_string)
        match = re.match(r"^(.*?\.\s)(.*?)(\.\s.*|$)", meta_string, re.DOTALL)
        if match:
            authors = (match.group(1) or "").strip()
            title = (match.group(2) or "").strip()
            journal = (match.group(3) or "").strip()
            if journal.startswith('. '):
                journal = journal[2:]
    quoted = re.search(r'[“"](.+?)[”"]', meta_string)  # ar5iv often renders titles as “Title” In Venue
    if quoted and len(quoted.group(1)) > 10:
        title = quoted.group(1)
    return {"meta_string": meta_string, "authors": authors, "title": title.strip(' .,'), "journal": journal}


def create_dict_for_citation(ul_element):
    out = {}
    for li in ul_element.find_all("li", recursive=False):
        if li.get('id'):
            out[li['id']] = parse_metadata([x.text.strip() for x in li.find_all('span', class_='ltx_bibblock')])
    return out


def generate_full_toc(soup):
    toc, stack = [], []
    stack = [(0, toc)]
    heading_tags = {'h1': 1, 'h2': 2, 'h3': 3, 'h4': 4, 'h5': 5}
    for tag in soup.find_all(heading_tags.keys()):
        level = heading_tags[tag.name]
        while stack and stack[-1][0] >= level:
            stack.pop()
        section = tag.find_parent('section', id=True)
        entry = {'title': tag.get_text(), 'id': section.get('id') if section else None, 'subsections': []}
        stack[-1][1].append(entry)
        stack.append((level, entry['subsections']))
    return toc


def parse_text(local_text, tag):
    ignore_tags = ['a', 'figure', 'center', 'caption', 'td', 'h1', 'h2', 'h3', 'h4', 'sup']
    for child in tag.children:
        if isinstance(child, bs4.element.Comment):
            continue
        if isinstance(child, bs4.element.NavigableString):
            local_text.append(child.get_text())
        elif isinstance(child, bs4.element.Tag):
            classes = child.get('class') or ['']
            if child.name in ignore_tags or classes[0] == 'navigation':
                continue
            if child.name == 'cite':
                hrefs = [a.get('href', '').strip('#') for a in child.find_all('a', class_='ltx_ref')]
                local_text.append('~\\cite{' + ', '.join(hrefs) + '}')
            elif child.name == 'img' and child.has_attr('alt'):
                if len(child['alt']) < 300000:
                    local_text.append(child['alt'])
            elif classes[0] in ('ltx_Math', 'ltx_equation'):
                local_text.append(child.get_text())
            elif child.name == 'section':
                return
            else:
                parse_text(local_text, child)


def clean_text(text):
    for item in ['=-1', '\t', '\xa0', '[]', '()', 'mathbb', 'mathcal', 'bm', 'mathrm', 'mathit', 'mathbf', 'mathbfcal', 'textbf', 'textsc', 'langle', 'rangle', 'mathbin']:
        text = text.replace(item, '')
    text = re.sub(' +', ' ', text)
    text = re.sub(r'\[[,]+\]', '', text)
    text = re.sub(r'\.(?!\d)', '. ', text)
    return re.sub('bib. bib', 'bib.bib', text)


STOP_SECTIONS = ['references', 'acknowledgments', 'acknowledgements', 'about this document', 'appendix']


def extract_sections(toc, soup):
    def walk(entries):
        kept = []
        for entry in entries:
            if any(w in entry['title'].lower() for w in STOP_SECTIONS):
                continue
            if entry['id']:
                section = soup.find(id=entry['id'])
                if section is not None:
                    local = []
                    parse_text(local, section)
                    if local:
                        entry['text'] = clean_text(''.join(local))
            entry['subsections'] = walk(entry['subsections'])
            kept.append(entry)
        return kept
    return walk(toc)


def flatten(sections, prefix=''):
    """Section title -> text, using PaSa's "parent child" naming for nested sections."""
    out = {}
    for s in sections:
        title = ' '.join((prefix + ' ' + s['title']).split())
        if s.get('text', '').strip():
            out[title] = s['text'].strip()
        out.update(flatten(s['subsections'], title))
    return out


def parse_html(html):
    """Return title, abstract, {section: text} and {section: [reference titles]} for an ar5iv page."""
    try:
        soup = bs4.BeautifulSoup(html, 'lxml')
    except bs4.FeatureNotFound:
        soup = bs4.BeautifulSoup(html, 'html.parser')
    abstract = soup.find(class_='ltx_abstract')
    biblist = soup.find(class_='ltx_biblist')
    refs = create_dict_for_citation(biblist) if biblist else {}
    body = {k: v for k, v in flatten(extract_sections(generate_full_toc(soup), soup)).items() if not k.lower().startswith(('abstract',))}
    title = soup.find(class_='ltx_title_document') or (soup.head.title if soup.head else None)
    doc_title = ' '.join(title.get_text().split()) if title else ''
    body = {(k[len(doc_title):].strip() if doc_title and k.startswith(doc_title) else k) or k: v for k, v in body.items()}
    cited, text = {}, {}
    for name, value in body.items():
        titles = []
        for group in re.findall(CITE, value, re.DOTALL):
            for key in group.split(','):
                ref = refs.get(key.strip())
                if ref and len(ref['title']) > 10 and ref['title'] not in titles:
                    titles.append(ref['title'])
        if titles:
            cited[name] = titles
        plain = ' '.join(re.sub(CITE, '', value).split())
        if len(plain) > 80:
            text[name] = plain
    return {'title': doc_title, 'abstract': ' '.join(abstract.get_text().split()).removeprefix('Abstract') .strip() if abstract else '',
            'sections': text, 'section_refs': cited}
