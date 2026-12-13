-- Um registo de peso por utilizador e dia (o upsert da app usa user_id,log_date).
-- Primeiro remove duplicados, mantendo o mais recente por created_at.
delete from weight_history w
using weight_history d
where w.user_id = d.user_id
  and w.log_date = d.log_date
  and (w.created_at, w.ctid) < (d.created_at, d.ctid);

alter table weight_history
  add constraint weight_history_user_date_key unique (user_id, log_date);
