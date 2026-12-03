import {createProjectQuestions} from './questions.js';
import {createProjectCollections} from './collections.js';
import {createProjectHome} from './home.js';
import {createProjectOutputs} from './outputs.js';
import {createProjectCanvas} from './canvas.js';
import {createProjectAnalysis} from './analysis.js';
import {createProjectRecords} from './records.js';
import {createProjectEditors} from './editors.js';
// Feature lifecycle and shared state are supplied explicitly by the workbench.
export function createFeature(host){
const {renderProjectOutputs}=createProjectOutputs(host,{get askProject(){return askProject},get projectDelete(){return projectDelete}});
const {projectPinEditor,openProjectReference,projectCanvasPreview,renderProjectCanvas,projectCanvasSignature}=createProjectCanvas(host,{});
const {askProject,projectAnalysisPrompt,renderProjectAnalysis}=createProjectAnalysis(host,{get renderProjectRecord(){return renderProjectRecord},get projectAssessmentEditor(){return projectAssessmentEditor}});
const {localProjectDay,recordTitle,renderProjectRecord,disposeRecords}=createProjectRecords(host,{get projectDelete(){return projectDelete},get projectReadingEditor(){return projectReadingEditor},get projectAssessmentEditor(){return projectAssessmentEditor},get projectPinEditor(){return projectPinEditor}});
const {createProject,projectQuestionEditor,projectDelete,linkProjectSource,projectReadingEditor,projectAssessmentEditor}=createProjectEditors(host,{});

const {renderDirectory,renderHeader,renderOverview}=createProjectHome(host,{get createProject(){return createProject},get askProject(){return askProject},get renderProjectRecord(){return renderProjectRecord}});

const {renderSources,renderTasks}=createProjectCollections(host,{get projectReadingEditor(){return projectReadingEditor},get renderProjectRecord(){return renderProjectRecord},get recordTitle(){return recordTitle}});

const {renderProjectQuestions}=createProjectQuestions(host,{get projectQuestionEditor(){return projectQuestionEditor},get linkProjectSource(){return linkProjectSource},get askProject(){return askProject},get projectPinEditor(){return projectPinEditor},get projectDelete(){return projectDelete},get renderProjectRecord(){return renderProjectRecord}});

function showProjects(p){
 disposeRecords();
 if(!host.projectModel){p.append(host.empty('项目组件未加载','请刷新页面后重试'));return}
 p.classList.add('project-page');const t=host.projectTopics().find(t=>t.id===host.projectPage),today=localProjectDay();
 if(!t){renderDirectory(p,today);return}
 renderHeader(p,t);
 const data=host.projectData(t),stats=host.projectModel.projectStats(host.workspace.data,t,today);
 if(host.projectTab==='overview'){
  renderOverview(p,t,data,stats);
 }else if(host.projectTab==='questions'){
  renderProjectQuestions(p,t,data);
 }else if(host.projectTab==='sources'){
  renderSources(p,t,data,stats);
 }else if(host.projectTab==='analysis'){renderProjectAnalysis(p,t)}else if(host.projectTab==='canvas'){renderProjectCanvas(p,t)}else if(host.projectTab==='outputs'){renderProjectOutputs(p,t)}else{
  renderTasks(p,t,data,today);
 }
}

return {showProjects};
}
