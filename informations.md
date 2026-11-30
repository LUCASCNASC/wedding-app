Criação de usuários 

API users:
- criar APIs de criação de usuários, deve ter os métodos POST, PUT, DELETE e GET (buscar todos e buscar um)

Interface Usuários:

- após logarmos, deve abrir a tela de dashboard. Nela teremos um menu lateral (hamburguer) termos a opção Usuários. Ao clicarmos, apareceça a listagem de todos os usuários cadastrados em uma grid, com as colunas name, username, email, ativo. A grid terá paginação de 15 cada. Terá um botão "Cadastro", que quando cicarmos abrirá uma tela de cadastro de usuário, onde preencheremos nome (obrigatório), username (obrigatório), email (obrigatório), telefone (não obrigatório), senha (obrigatório), confirmar senha (obrigatório), checkbox ativo, botão de salvar. Ao salvarmos, deverá aparecer um mensagem de sucesso (3 segundos) e sermos rediredionados para a tela de listagem de usuários, os mesmo deve ocorrer quando editarmos e deletarmos um usuário. 


API guests:
- criar APIs de criação de convidados, deve ter os métodos POST, PUT, DELETE e GET (buscar todos e buscar um)

Interface Convidados:

- após logarmos, deve abrir a tela de dashboard. Nela teremos um menu lateral (hamburguer) termos a opção Convidados. Quando clicamos nela, aparecerá uma maneira de cadastrarmos os convidados como uma lista e não um cadastro de uma vez (mas encontrar uma maneira de salvarmos um convidado por vez para cada um ter um ID no db, ou um cadastro em lote para cada um ter seu ID, o que eu não quero é precisar salvar um de cada vez), e para cada convidados poderemos inserir um nome (obrigatório), nome social  (naõ obrigatório), relação (obrigatório, selecionaremos uma relação, vinda da tabela relatioship), telefone (naõ obrigatório) e confirmação (estará bloqueado para ser preenchido, pois irá preeencher automaticamente quando a pessoa confirmar a presença). Após salvarmos, ele ficarão aparecendo na lista, todos certos, para podermos ver, editar (abre modal de confirmação) e deletar (abre modal de confirmação). Ao confirmar um cadastro um novo convidado, edição e deleção, deverá aparecer um mensagem de sucesso (3 segundos)

Observações:
- quando estivermos no meio do cadastro ou edição de usuário ou convidado, caso tentarmos sair da tela, ir para outra tela, recarregar a tela ou de qualquer outra maneira, deverá aparecer um modal de confirmação, avisando.
- ter total responsividade para desktop, mobile e tablet.
- no desktop e tablet, o botão sair deve ficar no canto superior direito da tela, no mobile deve ficar no final do menu hamburguer,
- quando um usuário estiver inativo, tratar a mensagem de erro do login, informando o porque.




Criação de tabelas:

1. tabela: users

id,
nome,
username,
email,
phone,
password,
is_active,
data de inclusão,
data de exclusão,
data de edição

2. tabela: guests
id,
name,
social_name;
phone,
relationship,
confirmed_presence,
data de inclusão,
data de exclusão,
data de edição

3. tabela: relatioship
id,
name,
data de inclusão,
data de exclusão

já crie os insert para mim, com as relações que podemos ter com as pessoas






