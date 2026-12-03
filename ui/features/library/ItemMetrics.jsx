import {Fragment} from 'react';
import {mountReact,unmountReact} from '../../core/react-mount.jsx';
function ItemMetrics({phase,metrics,message,onRetry}) {
  if(phase!=='ready')return <><span role="status">{message}</span>{onRetry&&<button type="button" className="text-btn" onClick={onRetry}>{phase==='unsaved'?'读取期刊指标':'重试'}</button>}</>;
  const cas=metrics?.journalRank?.cas,jcr=metrics?.journalRank?.jcr;
  const rows=[['中科院分区',cas?`${cas.tier} 区${cas.top?' Top':''}`:'未收录'],['IF',Number.isFinite(jcr?.impactFactor)?`${jcr.impactFactor}（JCR ${jcr.year}）`:'未收录'],['被引',Number.isFinite(metrics?.citedBy)?`${metrics.citedBy} 次`:'—']];
  return <dl className="metadata library-info-metrics-list">{rows.map(([label,value])=><Fragment key={label}><dt>{label}</dt><dd>{value}</dd></Fragment>)}</dl>;
}
export function renderItemMetrics(container,props){return mountReact(container,<ItemMetrics {...props}/>)}
export const disposeItemMetrics=unmountReact;
