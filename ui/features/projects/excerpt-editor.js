// Preserve the selected PDF source while the user chooses a project and writes a claim.
export function createProjectExcerptEditor(host){
 return function projectExcerptEditor(attachment,excerpt){
  if(host.workspace.busy||host.session.expired||!host.session.user)return;
  const attachmentId=attachment?.id,item=host.liveItems().find(item=>item.attachments?.some(file=>file.id===attachmentId));
  if(!item)return host.notify('请先将原文件保存到文献库',true);
  const choices=host.projectTopics().flatMap(project=>host.projectData(project).questions.filter(question=>question.kind==='question').map(question=>({projectId:project.id,questionId:question.id,label:project.title+' · '+question.text})));
  if(!choices.length)return host.notify('请先创建包含研究问题的项目',true);
  if(typeof excerpt?.text!=='string'||!excerpt.text.trim()||excerpt.text.length>2000)return host.notify('请选择不超过 2000 字的摘录',true);
  if(!Number.isSafeInteger(excerpt.page)||excerpt.page<1)return host.notify('未找到摘录页码，请重新选择',true);
  const source={kind:'attachment',sourceId:item.id,attachmentId,page:excerpt.page,quote:excerpt.text};
  const owner=host.session.user.id,epoch=host.session.epoch;
  function validate(choice){
   if(host.session.expired||owner!==host.session.user?.id||epoch!==host.session.epoch)throw Error('账号已变化，请重新选择摘录');
   const live=host.liveItems().find(item=>item.id===source.sourceId);
   if(!live?.attachments?.some(file=>file.id===source.attachmentId))throw Error('原文件已移除，请重新选择摘录');
   const project=host.projectTopics().find(project=>project.id===choice.projectId);
   if(!project||!host.projectData(project).questions.some(question=>question.id===choice.questionId&&question.kind==='question'))throw Error('研究问题已移除，请重新选择');
  }
  host.openEditor('选择摘录所属研究问题',form=>{
   if(!current())return;
   const value=form.get('target'),choice=typeof value==='string'&&/^\d+$/.test(value)?choices[Number(value)]:null;
   if(!choice)throw Error('请选择研究问题');validate(choice);const id=host.uid();
   host.projectEditor('保存 PDF 摘录为证据',choice.projectId,choice.projectId+':excerpt:'+id,form=>{
    validate(choice);const text=String(form.get('text')||'').trim();if(!text)throw Error('请填写证据支持的具体论述');
    return {type:'record.save',record:{id,questionId:choice.questionId,kind:'evidence',text,links:[]},source:{...source}};
   },()=>{
    host.field('text','这条证据支持什么具体论述？','','textarea',true).required=true;
    host.quoteField(item.title+' · 第 '+source.page+' 页 · 用户选取的摘录',source.quote);
   });
  });
  const current=host.editorGuard();
  host.projectSelectField('target','研究项目与问题',choices.map((choice,index)=>[String(index),choice.label]),'0');
 };
}
