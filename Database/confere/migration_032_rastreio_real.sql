-- Conferência da migration 032, mostrada pelo ensaio (Database/ensaia_migration.sh). Só lê.
-- Fica fora de sql/ porque tudo o que está lá roda no primeiro init do MySQL.
SELECT resource_id, resource_type, LEFT(resource_title, 60) AS titulo, duration_seconds AS segundos,
       LEFT(resource_url, 60) AS url
FROM resources WHERE resource_type IN ('video', 'podcast') ORDER BY resource_id;
-- Deve vir vazio: cronômetro ou música de teste que sobrou.
SELECT resource_id, resource_title AS sobrou_midia_de_teste FROM resources
WHERE resource_url LIKE '%soundhelix%' OR resource_url LIKE '%7NWN3wivxhA%' OR resource_url LIKE '%hp4wXxE4fxg%';
SELECT COUNT(*) AS progresso_guardado_na_copia FROM resource_progress_antes_032;
SELECT COUNT(*) AS progresso_que_ficou, SUM(media_ref IS NOT NULL) AS marcado_com_o_video_antigo FROM resource_progress;
