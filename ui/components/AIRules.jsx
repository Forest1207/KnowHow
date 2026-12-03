import {Fragment} from 'react';
export function FixedRules({rules}){return <><summary>默认指令与规则</summary>{[['system','默认系统指令'],['schema','默认输出格式'],['transport','传输规则'],['dataScope','资料范围']].map(([key,label])=><Fragment key={key}><h3>{label}</h3><pre className="ai-prompt-text">{rules[key]}</pre></Fragment>)}</>}
