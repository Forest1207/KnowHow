// R2 deletion is retried after access is revoked in D1. Never lose the object key.
export async function cleanupResearchFiles(E,owner=null){
 const cutoff=Date.now()-24*60*60*1000;
 await E.DB.batch([
 E.DB.prepare('INSERT OR IGNORE INTO research_file_cleanup(object_key,owner) SELECT object_key,owner FROM research_chat_files WHERE conversation_id IS NULL AND retained=0 AND created_at<? AND (? IS NULL OR owner=?)').bind(cutoff,owner,owner),
 E.DB.prepare('DELETE FROM research_chat_files WHERE conversation_id IS NULL AND retained=0 AND created_at<? AND (? IS NULL OR owner=?)').bind(cutoff,owner,owner)
 ]);
 const rows=(await E.DB.prepare('SELECT owner,object_key FROM research_file_cleanup WHERE (? IS NULL OR owner=?) LIMIT 50').bind(owner,owner).all()).results;
 for(const row of rows)try{
  await E.BUCKET.delete(row.object_key);
  await E.DB.prepare('DELETE FROM research_file_cleanup WHERE object_key=? AND owner=?').bind(row.object_key,row.owner).run();
 }catch{/* Keep the durable cleanup entry for the next worker tick. */}
}
