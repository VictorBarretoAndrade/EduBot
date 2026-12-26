FROM httpd

# Sem listagem de pastas e sem divulgar a versão do Apache.
RUN sed -i 's/Options Indexes FollowSymLinks/Options FollowSymLinks/' conf/httpd.conf \
 && printf 'ServerTokens Prod\nServerSignature Off\nTraceEnable Off\n' >> conf/httpd.conf

COPY ./files/ /usr/local/apache2/htdocs/

EXPOSE 80
