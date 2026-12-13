# RoStudio

RoStudio é um projeto experimental inspirado no Roblox Studio. Está atualmente em **Alpha** e ainda está a ser desenvolvido por fases.

## Estado do projeto

- **Alpha:** funcionalidades incompletas, alterações frequentes e possíveis erros.
- O editor 3D e o servidor local estão em desenvolvimento.
- Os projetos `.rbxl` usam o formato próprio do RoStudio e não são compatíveis com o Roblox Studio.
- Scripts e LocalScripts usam Luau como linguagem prevista; a execução completa de scripts ainda está em desenvolvimento.

## Instalação e execução

O editor é executado localmente. Usa o instalador para descarregar o código-fonte, preparar o Node.js quando necessário e iniciar o servidor.

**Termux (Android) ou Linux compatível:**

```bash
curl -fsSL https://raw.githubusercontent.com/afonsomiguelito13-collab/RoStudio/main/install.sh | bash
```

O instalador:
1. Verifica se o Node.js está instalado.
2. Se necessário, instala Node.js e unzip através do gestor de pacotes suportado.
3. Descarrega o código-fonte da branch `main`.
4. Extrai os ficheiros para `~/RoStudio`.
5. Executa `npm start`.

Depois de iniciado, abre **http://localhost:3000** no navegador do mesmo dispositivo. Mantém o terminal aberto enquanto utilizas o editor.

### Alterar a porta

Por predefinição, o servidor usa a porta `3000`. Podes escolher outra:

```bash
node server.js --port 4000
```

Também funciona com `npm start`:

```bash
npm start -- --port 4000
```

Ou através da variável de ambiente:

```bash
PORT=4000 npm start
```

Depois abre **http://localhost:4000**. A porta tem de ser um número entre 1 e 65535. Se já estiver ocupada, o servidor avisa para escolheres outra.

Para rever o instalador antes de o executar:

```bash
curl -fsSLo install.sh https://raw.githubusercontent.com/afonsomiguelito13-collab/RoStudio/main/install.sh
less install.sh
bash install.sh
```

## Atualizações

Dentro da pasta do projeto, executa o atualizador disponibilizado no repositório, se já estiver instalado:

```bash
./atualizar-rostudio.sh
```

## Desenvolvimento

O servidor usa Node.js e não requer dependências npm externas neste momento.

```bash
npm start
```

## Aviso

O RoStudio é um projeto independente e não é um produto oficial da Roblox Corporation.
