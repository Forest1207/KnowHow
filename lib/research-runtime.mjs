import {runWebRetrieval} from './web-retrieval.mjs';
import {runResearchSearch} from './research-search.mjs';
import {evidenceFetch} from './literature-evidence.mjs';
import {sharedCrossrefFetch} from './crossref-gate.mjs';
import {activeProviderForPreview, providerCredentials, invoke} from './providers.mjs';
import {agentConfigured, agentSearch, agentJobKey, readAgentJob, mergeAgentResult} from './literature-agent.mjs';

const fail = message => { throw Object.assign(new Error(message), {status: 409}); };

export function createResearchRuntime(env, owner, guard, dependencies = {}) {
  const services = {
    runResearchSearch, evidenceFetch, sharedCrossrefFetch, activeProviderForPreview,
    providerCredentials, invoke, agentConfigured, agentSearch, agentJobKey,
    readAgentJob, mergeAgentResult, fetch, ...dependencies
  };
  let modelCalls = 0;
  let modelPending = false;

  async function search(plan, input, onStage, context) {
    await guard();
    let result = await services.runResearchSearch(plan, {
      fetchText: async (url, options) => new Response(await services.evidenceFetch(
        env.DB, new URL(url instanceof Request ? url.url : String(url)), services.fetch, 15000, options?.signal
      )),
      crossrefFetch: (url, options) => services.sharedCrossrefFetch(env.DB, url, options),
      openAlexKey: env.OPENALEX_API_KEY || '',
      openAlexFetch: (url, options) => services.fetch(url, {
        ...options, redirect: 'manual',
        headers: {Accept: 'application/json', 'User-Agent': 'KnowledgeAtlas/3.0 (literature search)'}
      })
    });
    await guard();
    if (input && services.agentConfigured(env)) {
      await onStage?.('agent', result);
      const llm = await services.providerCredentials(env, owner, input);
      const jobId = await services.agentJobKey(env.LITERATURE_AGENT_TOKEN, owner, input.requestId);
      result = await services.agentSearch(env, result, llm, {
        priorCandidates: context?.previousSession?.candidates || [], jobId, guard,
        onJob: async agentJob => onStage?.('agent', {...result, agentJob})
      });
      await guard();
    }
    return result;
  }

  async function recover({requestId, jobId, plan}) {
    await guard();
    if (!services.agentConfigured(env) || jobId !== await services.agentJobKey(env.LITERATURE_AGENT_TOKEN, owner, requestId)) {
      return {status: 'not_found'};
    }
    const job = await services.readAgentJob(env, jobId);
    await guard();
    return job.status === 'completed'
      ? {...job, result: services.mergeAgentResult({plan, candidates: [], sources: [], steps: []}, job.result)}
      : job;
  }

  async function callModel(messages, input, {synthesis = false, dialogue = false, tools, toolChoice} = {}) {
    if (modelPending || modelCalls >= 2 || synthesis !== (modelCalls === 1)) fail('本轮模型调用顺序无效，未继续调用');
    modelPending = true;
    try {
      await guard();
      const provider = dependencies.providerId?await env.DB.prepare('SELECT id,base_url,model FROM ai_providers WHERE owner=? AND id=?').bind(owner,dependencies.providerId).first():await services.activeProviderForPreview(env, owner);
      if(!provider)fail('本轮 AI 服务已删除');
      if (provider.id !== input.expectedProviderId || provider.base_url !== input.expectedBaseUrl || provider.model !== input.expectedModel) {
        fail('AI 服务已变化，请重新选择模型后发送');
      }
      // Provider resolution is asynchronous; the original operation may have ended.
      await guard();
      modelCalls++;
      await dependencies.onPhase?.(synthesis?'正在组织回答':'正在理解问题');
      const result = await services.invoke(env, owner, {
        id: provider.id, prompt: '', confirmed: input.confirmed,
        expectedProviderId: input.expectedProviderId, expectedBaseUrl: input.expectedBaseUrl,
        expectedModel: input.expectedModel, messages, throttle: false, dialogue, tools, toolChoice,signal:dependencies.signal,onText:dependencies.onText?async text=>dependencies.onText(text,{synthesis}):undefined
      });
      await guard();
      return result;
    } finally {
      modelPending = false;
    }
  }

  async function web(query,context={}) {
    await guard();
    const result=await runWebRetrieval(env,query,{...context,fetcher:services.fetch});
    await guard();
    return result;
  }
  return {search, web, recover, callModel};
}
