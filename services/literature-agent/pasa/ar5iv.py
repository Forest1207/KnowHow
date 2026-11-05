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


HEADING_TAGS = {'h1', 'h2', 'h3', 'h4', 'h5', 'h6'}
STOP_SECTIONS = {'references', 'bibliography', 'acknowledgments', 'acknowledgements', 'about this document'}


def generate_full_toc(soup):
    # Use section ownership, not heading levels: LaTeXML can jump from h3 to h5.
    toc, entries = [], {}
    for tag in soup.find_all(list(HEADING_TAGS)):
        section = tag.find_parent('section')
        if section is None or id(section) in entries or tag.find_parent(['figure', 'table', 'nav']):
            continue
        entry = {'title': tag.get_text(' ', strip=True), 'id': section.get('id'),
                 'subsections': [], '_section': section}
        parent = next((entries[id(p)] for p in section.parents if id(p) in entries), None)
        (parent['subsections'] if parent else toc).append(entry)
        entries[id(section)] = entry
    return toc


def math_text(tag):
    """Select one math representation; itertext duplicates MathML plus its TeX annotation."""
    if tag.get('alttext'):
        return tag['alttext']
    if tag.name == 'img' and tag.get('alt'):
        return tag['alt']
    annotation = tag.find('annotation', attrs={'encoding': re.compile(r'(?:x-)?tex$', re.I)})
    if annotation is not None:
        return annotation.get_text()
    if tag.name in ('msup', 'msub', 'msubsup', 'mfrac', 'msqrt', 'mroot', 'mfenced',
                    'munder', 'mover', 'munderover', 'mtable', 'mtr'):
        parts = [math_text(child) for child in tag.children if isinstance(child, bs4.element.Tag)]
        if len(parts) == 2 and tag.name in ('msup', 'msub', 'munder', 'mover'):
            return parts[0] + ('^' if tag.name in ('msup', 'mover') else '_') + '{' + parts[1] + '}'
        if len(parts) == 3 and tag.name in ('msubsup', 'munderover'):
            return parts[0] + '_{' + parts[1] + '}^{' + parts[2] + '}'
        if len(parts) == 2 and tag.name == 'mfrac':
            return '(' + parts[0] + ')/(' + parts[1] + ')'
        if tag.name == 'msqrt':
            return 'sqrt(' + ''.join(parts) + ')'
        if tag.name == 'mroot' and len(parts) == 2:
            return 'root[' + parts[1] + '](' + parts[0] + ')'
        if tag.name == 'mfenced':
            separators = ''.join(tag.get('separators', ',').split())
            middle = ''.join(value + (separators[min(i, len(separators) - 1)]
                                     if separators and i < len(parts) - 1 else '')
                             for i, value in enumerate(parts))
            return tag.get('open', '(') + middle + tag.get('close', ')')
        if tag.name in ('mtable', 'mtr'):
            return ('; ' if tag.name == 'mtable' else ', ').join(parts)
    return ''.join(math_text(child) if isinstance(child, bs4.element.Tag) else str(child)
                   for child in tag.children
                   if not isinstance(child, bs4.element.Comment)
                   and not (isinstance(child, bs4.element.Tag) and child.name in ('annotation', 'annotation-xml')))


def table_text(table, section_ids):
    """Keep cell boundaries and spanning headers so adjacent numbers never concatenate."""
    rows, spans = [], {}
    caption = table.find('caption', recursive=False)
    if caption is not None:
        local = []
        parse_text(local, caption, section_ids)
        rows.append(' '.join(''.join(local).split()))
    for row in table.find_all('tr'):
        if row.find_parent('table') is not table:
            continue
        values = {col: value for col, (remaining, value) in spans.items()}
        next_spans = {col: (remaining - 1, value) for col, (remaining, value) in spans.items() if remaining > 1}
        col = 0
        for cell in row.find_all(['td', 'th'], recursive=False):
            while col in values:
                col += 1
            local = []
            parse_text(local, cell, section_ids)
            value = ' '.join(''.join(local).split())
            def span_count(attribute):
                try:
                    return min(100, max(1, int(cell.get(attribute, 1))))
                except (TypeError, ValueError):
                    return 1
            width, height = span_count('colspan'), span_count('rowspan')
            for offset in range(width):
                cell_value = value if offset == 0 else ''
                values[col + offset] = cell_value
                if height > 1:
                    next_spans[col + offset] = (height - 1, cell_value)
            col += width
        if values:
            rows.append(' | '.join(values.get(i, '') for i in range(max(values) + 1)))
        spans = next_spans
    return '\n'.join(rows)


def parse_text(local_text, tag, section_ids=None):
    for child in tag.children:
        if isinstance(child, bs4.element.Comment):
            continue
        if isinstance(child, bs4.element.NavigableString):
            local_text.append(str(child))
        elif isinstance(child, bs4.element.Tag):
            classes = child.get('class') or []
            classes = set(classes.split() if isinstance(classes, str) else classes)
            if (child.name in HEADING_TAGS | {'script', 'style', 'nav', 'footer', 'annotation', 'annotation-xml'}
                    or classes.intersection({'navigation', 'ltx_note_mark', 'ltx_page_footer', 'ltx_biblist'})):
                continue
            # Child sections have their own evidence. Keep reading siblings after them.
            if child.name == 'section' and (section_ids is None or id(child) in section_ids):
                continue
            if child.name == 'cite':
                hrefs = [a.get('href', '').removeprefix('#') for a in child.find_all('a', class_='ltx_ref')]
                if hrefs:
                    local_text.append('~\\cite{' + ', '.join(hrefs) + '}')
                else:
                    parse_text(local_text, child, section_ids)
            elif child.name == 'img' and child.has_attr('alt'):
                if len(child['alt']) < 300000:
                    local_text.extend([' ', child['alt'], ' '])
            elif child.name == 'math' or 'ltx_Math' in classes:
                local_text.append(math_text(child))
            elif child.name == 'table' and not classes.intersection({'ltx_equation', 'ltx_equationgroup', 'ltx_eqn_table'}):
                local_text.extend(['\n', table_text(child, section_ids), '\n'])
            elif child.name in ('sup', 'sub'):
                local = []
                parse_text(local, child, section_ids)
                local_text.append(('^' if child.name == 'sup' else '_') + '{' + ''.join(local) + '}')
            else:
                block = child.name in {'p', 'div', 'figure', 'figcaption', 'caption', 'li', 'tr', 'section', 'br'}
                if block or child.name in ('td', 'th'):
                    local_text.append('\n' if block else ' ')
                parse_text(local_text, child, section_ids)
                if block or child.name in ('td', 'th'):
                    local_text.append('\n' if block else ' ')


def clean_text(text):
    # Normalize layout only. Removing =-1, TeX commands or periods changes evidence.
    text = text.replace('\xa0', ' ').replace('\u200b', '')
    text = '\n'.join(' '.join(line.split()) for line in text.splitlines())
    return re.sub(r'\n{3,}', '\n\n', text).strip()


def extract_sections(toc, soup):
    section_ids = set()
    def collect(entries):
        for entry in entries:
            section = entry.get('_section')
            if section is not None:
                section_ids.add(id(section))
            collect(entry['subsections'])
    collect(toc)

    def walk(entries):
        kept = []
        for entry in entries:
            heading = re.sub(r'^\d+(?:\.\d+)*\.?\s*', '', entry['title'].lower()).strip(' :')
            if heading in STOP_SECTIONS:
                continue
            section = entry.get('_section')
            if section is None and entry['id']:
                section = soup.find(id=entry['id'])
            if section is not None:
                local = []
                parse_text(local, section, section_ids)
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
            out[title] = '\n\n'.join(filter(None, [out.get(title), s['text'].strip()]))
        for name, value in flatten(s['subsections'], title).items():
            out[name] = '\n\n'.join(filter(None, [out.get(name), value]))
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
        plain = clean_text(re.sub(CITE, ' ', value))
        if plain:
            text[name] = plain
    return {'title': doc_title, 'abstract': ' '.join(abstract.get_text().split()).removeprefix('Abstract') .strip() if abstract else '',
            'sections': text, 'section_refs': cited}
