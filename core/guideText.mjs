import {defaults,dimensionsById,experts,settingsFor} from './guides.mjs'

const builtIn=defaults()
const sampleGlossary=settingsFor({},true).glossary

const titles={
 data:'Data consistency',logic:'Reasoning',cite:'References',
 terms:'Writing & terms',layout:'Layout',blind:'Anonymity'
}

const guides={
 data:`# Data consistency guide
Check numbers, units, signs and statistical conclusions. Distinguish percentage points, relative percentage changes and absolute differences.

## What to check
- Compare the abstract, tables, PDF and any supplied CSV files. First verify the dataset, method, budget and metric definitions.
- Recalculate totals from numerators and denominators. Avoid averaging percentages across groups of different sizes.
- Check intervals, rounding, sample sizes, the direction of comparisons with baselines and unusual ratios.
- If you cannot trace a value to its source, ask for evidence. Never invent data.

## What to report
Give the file and line number for each discrepancy. Show your calculation and identify the evidence you used.`,
 logic:`# Reasoning guide
Trace the argument from the research question through the assumptions, methods and evidence to the conclusions.

## What to check
- Flag causal claims based on correlation and conclusions that extend beyond the tested settings.
- Find an experiment or proof in the paper for each contribution claimed in the abstract. Distinguish the conditions of a theorem from empirical assumptions.
- Preserve negation, qualifications and uncertainty. Make the subject and action clear and remove unnecessary wording.
- When a comparison lacks controls, ask a question and identify the missing evidence.`,
 cite:`# References guide
Check that every citation and cross-reference has a unique, valid target.

## What to check
- Match citation commands to BibTeX entries. Look for duplicate keys, empty keys and unresolved citations.
- Check label definitions and confirm that references to figures, tables and equations point to the intended objects.
- Use the references supplied by the author to assess whether they support the claims.
- A citation key alone cannot establish that a source exists. Never infer findings from a title or invent authors, volume or issue numbers, DOIs or citation keys.`,
 terms:`# Writing and terminology guide
Follow the project glossary. Tighten the prose while preserving equations, labels, cross-references and technical meaning.

## What to check
- Define abbreviations on first use. Keep method names, capitalization and hyphenation consistent.
- Correct repeated words and clear spelling errors. Remove empty modifiers.
- Preserve numbers, qualifications and the strength of each claim. Ask the author before changing technical meaning.`,
 layout:`# Layout guide
Review the PDF alongside the actual build log.

## What to check
- Locate paragraphs, equations, tables and long identifiers that run outside the text area. Prefer layouts that allow line breaks.
- Check that captions explain the variables, units, subjects and comparison conditions. Make sure readers can distinguish items without relying on color alone.
- Look for stranded headings, overlaps, obscured content, misplaced floats and unresolved numbering.
- Preserve the margins and experimental content when addressing page limits.`,
 blind:`# Anonymity and submission guide
Suggest removing identifying details only for anonymous review. First check the current rules of the target conference or journal.

## What to check
- Look for author names, email addresses, affiliations, project links, acknowledgments, grant numbers and PDF author metadata.
- Inspect captions, appendices and repository links for indirect identifiers. Suggest anonymous wording when needed.
- Keep legitimate citations and essential information. Preserve a version that restores author details.
- Ask the author to verify images, supplementary files, page count and template against the current submission requirements.`
}

const glossary=`# Project glossary

# Use one rule per line. Write original => preferred or ban: word.
# Examples
# data set => dataset
# ban: obviously`

const profiles={
 general:{name:'Academic editor',venue:'General',focus:'Resolve factual conflicts first, then review language and layout while preserving the author’s voice.'},
 ml:{name:'Machine learning',focus:'Check whether the assumptions support the theorems. Assess baseline coverage, sample independence, confidence intervals and the limits of the statistical evidence.'},
 nlp:{name:'Natural language processing',focus:'Check data splits, training data contamination, prompt sensitivity, decoding settings, annotation consistency and language coverage.'},
 vision:{name:'Computer vision',focus:'Review figure legends and visual clarity. Check whether the ablations and preprocessing support the conclusions. Look for identifying details in images.'},
 systems:{name:'Computer systems',focus:'Verify hardware, concurrent load, throughput and tail latency. Distinguish simulated costs from elapsed time.'},
 repro:{name:'Reproducibility',venue:'Cross-disciplinary',focus:'Trace raw counts, data sources, parameters and random seeds through the summary tables. Distinguish reproduction, recalculation and extrapolation.'}
}

export function dimensionTitle(id,locale){
 if(locale==='en'&&Object.hasOwn(titles,id))return titles[id]
 return dimensionsById[id]?.name||id
}

//只有原文与内置内容完全相同时才切换语言
export function guideText(id,raw,locale){
 if(locale!=='en'||typeof raw!=='string')return raw
 if(id==='glossary'){
  if(raw===builtIn.glossary)return glossary
  if(raw===sampleGlossary)return glossary+'\n\nban: must\nadaptive router => Adaptive Router'
  return raw
 }
 return Object.hasOwn(guides,id)&&raw===builtIn.guides[id]?guides[id]:raw
}

export function expertText(expert,locale){
 if(locale!=='en'||!expert||!Object.hasOwn(profiles,expert.id))return expert
 const original=experts.find(e=>e.id===expert.id)
 if(!original||expert.name!==original.name||expert.focus!==original.focus||expert.venue!==original.venue)return expert
 return {...expert,...profiles[expert.id]}
}
