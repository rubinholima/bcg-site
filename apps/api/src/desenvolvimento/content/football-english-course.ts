import type { LearningContentManifest } from './learning-content.types';
import { FOOTBALL_ENGLISH_CONTENT_KEY, FOOTBALL_PASSING_SCORE } from '../academy-access.util';

type Vocab = { en: string; pt: string; usage: string };
type Line = { speaker: string; en: string; pt: string };

type LessonInput = {
  key: string;
  title: string;
  objectives: string[];
  vocabulary: Vocab[];
  examples: { en: string; pt: string }[];
  dialogue: Line[];
  grammar: string;
  context: string;
};

const MODULES: Array<{ key: string; title: string; lessons: LessonInput[]; quiz: string[][] }> = [
  {
    key: 'm1-introductions',
    title: 'MODULE 1 — Introductions and basic English',
    lessons: [
      {
        key: 'l01-greetings',
        title: 'Greetings and introductions',
        objectives: [
          'Cumprimentar alguém no futebol conforme o momento do dia.',
          'Dizer e perguntar o nome.',
          'Encerrar uma conversa curta com educação.',
        ],
        vocabulary: [
          { en: 'Good morning', pt: 'Bom dia', usage: 'Use ao chegar no treino pela manhã.' },
          { en: 'Nice to meet you', pt: 'Prazer em conhecer você', usage: 'Diga depois de ouvir o nome de alguém.' },
          { en: 'My name is…', pt: 'Meu nome é…', usage: 'Apresente-se para a comissão ou para um adversário.' },
          { en: 'See you later', pt: 'Até mais', usage: 'Use ao sair do vestiário ou do campo.' },
        ],
        examples: [
          { en: 'Good morning, coach.', pt: 'Bom dia, treinador.' },
          { en: 'Nice to meet you. I am the new analyst.', pt: 'Prazer. Eu sou o novo analista.' },
          { en: 'See you later at the pitch.', pt: 'Até mais no campo.' },
        ],
        dialogue: [
          { speaker: 'Coach', en: 'Good morning. What is your name?', pt: 'Bom dia. Qual é o seu nome?' },
          { speaker: 'Player', en: 'Good morning. My name is Lucas.', pt: 'Bom dia. Meu nome é Lucas.' },
          { speaker: 'Coach', en: 'Nice to meet you, Lucas.', pt: 'Prazer em conhecer você, Lucas.' },
          { speaker: 'Player', en: 'Nice to meet you too. See you later.', pt: 'Prazer também. Até mais.' },
        ],
        grammar: 'Em apresentações, use I am / My name is. What is your name? pergunta o nome. Too significa “também” em Nice to meet you too.',
        context: 'Primeiro dia de um atleta ou de um membro da comissão no centro de treinamento.',
      },
      {
        key: 'l02-personal-information',
        title: 'Personal information, numbers and countries',
        objectives: [
          'Dizer idade, número e país.',
          'Perguntar de onde alguém é.',
          'Entender números usados em elenco e camisa.',
        ],
        vocabulary: [
          { en: 'I am from Brazil', pt: 'Eu sou do Brasil', usage: 'Responda Where are you from?' },
          { en: 'How old are you?', pt: 'Quantos anos você tem?', usage: 'Pergunta de idade. Não use para cobrar documento.' },
          { en: 'shirt number', pt: 'número da camisa', usage: 'Use no elenco e na súmula.' },
          { en: 'twenty-one', pt: 'vinte e um', usage: 'Números de 21 a 99 juntam dezena e unidade com hífen.' },
        ],
        examples: [
          { en: 'I am from Brazil. I am twenty-one.', pt: 'Eu sou do Brasil. Eu tenho vinte e um anos.' },
          { en: 'My shirt number is ten.', pt: 'O número da minha camisa é dez.' },
          { en: 'She is from Argentina.', pt: 'Ela é da Argentina.' },
        ],
        dialogue: [
          { speaker: 'Staff', en: 'Where are you from?', pt: 'De onde você é?' },
          { speaker: 'Player', en: 'I am from Brazil.', pt: 'Eu sou do Brasil.' },
          { speaker: 'Staff', en: 'How old are you?', pt: 'Quantos anos você tem?' },
          { speaker: 'Player', en: 'I am eighteen. My shirt number is seven.', pt: 'Eu tenho dezoito. Minha camisa é a sete.' },
        ],
        grammar: 'I am from + país. How old are you? responde-se com I am + idade, não com I have. Números: one, two, three, four, five, six, seven, eight, nine, ten.',
        context: 'Cadastro de um atleta com a coordenação antes do primeiro treino.',
      },
      {
        key: 'l03-football-professional',
        title: 'Introducing yourself as a football professional',
        objectives: [
          'Dizer a função no futebol.',
          'Apresentar um colega de forma simples.',
          'Falar em que clube você trabalha.',
        ],
        vocabulary: [
          { en: 'I am a player', pt: 'Eu sou jogador', usage: 'Troque player por coach, analyst, physiotherapist ou executive.' },
          { en: 'I work at the club', pt: 'Eu trabalho no clube', usage: 'Work at indica o lugar de trabalho.' },
          { en: 'This is our coach', pt: 'Este é o nosso treinador', usage: 'Use para apresentar outra pessoa.' },
          { en: 'technical staff', pt: 'comissão técnica', usage: 'O grupo de treinadores e apoio do time.' },
        ],
        examples: [
          { en: 'I am a physiotherapist. I work at the club.', pt: 'Eu sou fisioterapeuta. Eu trabalho no clube.' },
          { en: 'This is Ana. She is an analyst.', pt: 'Esta é a Ana. Ela é analista.' },
          { en: 'He is part of the technical staff.', pt: 'Ele faz parte da comissão técnica.' },
        ],
        dialogue: [
          { speaker: 'Executive', en: 'Welcome. What do you do?', pt: 'Bem-vindo. O que você faz?' },
          { speaker: 'Coach', en: 'I am a coach. I work with the under-17 team.', pt: 'Eu sou treinador. Eu trabalho com o sub-17.' },
          { speaker: 'Executive', en: 'This is Paulo. He is a player.', pt: 'Este é o Paulo. Ele é jogador.' },
          { speaker: 'Coach', en: 'Nice to meet you. I am part of the technical staff.', pt: 'Prazer. Eu faço parte da comissão técnica.' },
        ],
        grammar: 'What do you do? pergunta a profissão. A resposta é I am a + função. This is apresenta alguém que está perto de você.',
        context: 'Reunião curta entre diretoria, comissão e um atleta novo.',
      },
    ],
    quiz: [
      ['Qual cumprimento combina com a chegada da manhã?', 'Good morning', 'Good night', 'See you later', '0'],
      ['Como você diz seu nome?', 'My name is Lucas', 'I am from name', 'Nice to later', '0'],
      ['Where are you from? pergunta:', 'a idade', 'o país de origem', 'o número da camisa', '1'],
      ['I am a coach significa:', 'Eu sou treinador', 'Eu trabalho amanhã', 'Eu sou do Brasil', '0'],
      ['This is our analyst apresenta:', 'você mesmo apenas', 'outra pessoa', 'o placar do jogo', '1'],
    ],
  },
  {
    key: 'm2-vocabulary',
    title: 'MODULE 2 — Football vocabulary',
    lessons: [
      {
        key: 'l04-positions',
        title: 'Football positions and player roles',
        objectives: ['Nomear as posições principais.', 'Dizer onde você joga.', 'Entender uma troca simples de posição.'],
        vocabulary: [
          { en: 'goalkeeper', pt: 'goleiro', usage: 'Quem defende o gol.' },
          { en: 'defender', pt: 'zagueiro / defensor', usage: 'Posição de defesa.' },
          { en: 'midfielder', pt: 'meio-campista', usage: 'Atua no meio do campo.' },
          { en: 'forward', pt: 'atacante', usage: 'Joga perto do gol adversário.' },
        ],
        examples: [
          { en: 'I play as a midfielder.', pt: 'Eu jogo como meio-campista.' },
          { en: 'She is the goalkeeper today.', pt: 'Ela é a goleira hoje.' },
          { en: 'We need another defender.', pt: 'Precisamos de outro defensor.' },
        ],
        dialogue: [
          { speaker: 'Coach', en: 'What position do you play?', pt: 'Em que posição você joga?' },
          { speaker: 'Player', en: 'I play as a forward.', pt: 'Eu jogo como atacante.' },
          { speaker: 'Coach', en: 'Today you start as a midfielder.', pt: 'Hoje você começa como meio-campista.' },
          { speaker: 'Player', en: 'Okay, coach.', pt: 'Certo, treinador.' },
        ],
        grammar: 'Play as a + posição. What position do you do? está errado. A pergunta correta é What position do you play?',
        context: 'Conversa de elenco antes de definir a equipe titular.',
      },
      {
        key: 'l05-pitch-equipment',
        title: 'The football pitch and equipment',
        objectives: ['Nomear partes do campo.', 'Pedir equipamento básico.', 'Indicar um lugar no gramado.'],
        vocabulary: [
          { en: 'pitch', pt: 'campo', usage: 'O gramado onde se joga. Field também é usado.' },
          { en: 'goal', pt: 'gol', usage: 'A trave e também o tento marcado.' },
          { en: 'penalty area', pt: 'grande área', usage: 'A área em frente ao gol.' },
          { en: 'ball', pt: 'bola', usage: 'Peça central do jogo.' },
        ],
        examples: [
          { en: 'The ball is in the penalty area.', pt: 'A bola está na grande área.' },
          { en: 'Bring the balls to the pitch.', pt: 'Traga as bolas para o campo.' },
          { en: 'Wait by the goal.', pt: 'Espere perto do gol.' },
        ],
        dialogue: [
          { speaker: 'Coach', en: 'Where is the ball?', pt: 'Onde está a bola?' },
          { speaker: 'Player', en: 'It is in the penalty area.', pt: 'Ela está na grande área.' },
          { speaker: 'Staff', en: 'Please bring two balls to the pitch.', pt: 'Por favor, traga duas bolas para o campo.' },
          { speaker: 'Player', en: 'Okay. I will leave them by the goal.', pt: 'Certo. Vou deixá-las perto do gol.' },
        ],
        grammar: 'It is indica lugar de um objeto. Where is the ball? responde-se com It is in/by/on. Please torna o pedido educado.',
        context: 'Organização do treino: material e posicionamento no campo.',
      },
      {
        key: 'l06-actions',
        title: 'Basic football actions and match vocabulary',
        objectives: ['Usar verbos de ação do jogo.', 'Entender um pedido tático curto.', 'Falar de gol, passe e chute.'],
        vocabulary: [
          { en: 'pass the ball', pt: 'passe a bola', usage: 'Ordem ou descrição de um passe.' },
          { en: 'shoot', pt: 'chutar / finalizar', usage: 'Chute em direção ao gol.' },
          { en: 'keep possession', pt: 'mantenha a posse de bola', usage: 'Pedido para não entregar a bola.' },
          { en: 'goal', pt: 'gol', usage: 'Aqui, o ponto marcado.' },
        ],
        examples: [
          { en: 'Pass the ball to the right.', pt: 'Passe a bola para a direita.' },
          { en: 'Keep possession.', pt: 'Mantenha a posse de bola.' },
          { en: 'Shoot if you have space.', pt: 'Finalize se você tiver espaço.' },
        ],
        dialogue: [
          { speaker: 'Coach', en: 'Keep possession. Do not rush the shot.', pt: 'Mantenha a posse. Não apresse o chute.' },
          { speaker: 'Player', en: 'Should I pass or shoot?', pt: 'Eu devo passar ou chutar?' },
          { speaker: 'Coach', en: 'Pass first. Shoot only in the penalty area.', pt: 'Passe primeiro. Chute só na grande área.' },
          { speaker: 'Player', en: 'Understood.', pt: 'Entendido.' },
        ],
        grammar: 'Ordens no treino usam o verbo no imperativo, sem you: Pass, Shoot, Keep. Should I…? pede uma orientação.',
        context: 'Instrução rápida durante um jogo-treino.',
      },
    ],
    quiz: [
      ['I play as a goalkeeper significa que a pessoa é:', 'goleira', 'árbitra', 'executiva', '0'],
      ['Pitch é:', 'o campo', 'a chuteira', 'o vestiário', '0'],
      ['Penalty area é:', 'o meio do campo', 'a grande área', 'o banco de reservas', '1'],
      ['Keep possession pede para:', 'chutar de longe', 'manter a posse de bola', 'sair do campo', '1'],
      ['Pass the ball to the right pede um passe para:', 'a esquerda', 'a direita', 'trás do gol', '1'],
    ],
  },
  {
    key: 'm3-training',
    title: 'MODULE 3 — Training and coaching',
    lessons: [
      {
        key: 'l07-instructions',
        title: 'Common training instructions',
        objectives: ['Seguir instruções curtas de treino.', 'Pedir para repetir.', 'Confirmar que entendeu.'],
        vocabulary: [
          { en: 'Listen', pt: 'Escutem', usage: 'O treinador pede atenção.' },
          { en: 'Again', pt: 'De novo', usage: 'Repetir o exercício.' },
          { en: 'Slow down', pt: 'Vá mais devagar', usage: 'Reduzir a velocidade da ação.' },
          { en: 'Well done', pt: 'Muito bem', usage: 'Elogio depois de uma execução correta.' },
        ],
        examples: [
          { en: 'Listen, please. We start again.', pt: 'Escutem, por favor. Começamos de novo.' },
          { en: 'Slow down and pass.', pt: 'Vá mais devagar e passe.' },
          { en: 'Well done. Same action again.', pt: 'Muito bem. A mesma ação de novo.' },
        ],
        dialogue: [
          { speaker: 'Coach', en: 'Listen. Pass, move, and pass again.', pt: 'Escutem. Passem, movam-se e passem de novo.' },
          { speaker: 'Player', en: 'Can you say that again, please?', pt: 'Você pode dizer isso de novo, por favor?' },
          { speaker: 'Coach', en: 'Yes. Slow down. Pass and move.', pt: 'Sim. Vá mais devagar. Passe e mova-se.' },
          { speaker: 'Player', en: 'Understood. Thank you.', pt: 'Entendido. Obrigado.' },
        ],
        grammar: 'Can you say that again, please? é a forma educada de pedir repetição. Sequências de imperativo separam ações: Pass, move, and pass again.',
        context: 'Exercício de passe em que o atleta ainda não entendeu o ritmo.',
      },
      {
        key: 'l08-passing-movement',
        title: 'Passing, movement and positioning',
        objectives: ['Pedir movimentação.', 'Falar de espaço livre.', 'Combinar passe e apoio.'],
        vocabulary: [
          { en: 'Move into space', pt: 'Movimente-se para o espaço livre', usage: 'Pedido para sair da marcação.' },
          { en: 'Show for the ball', pt: 'Peça a bola / apareça', usage: 'Oferecer linha de passe.' },
          { en: 'wide', pt: 'aberto, pela lateral', usage: 'Posição longe do centro.' },
          { en: 'support', pt: 'apoio', usage: 'Estar perto para receber o passe.' },
        ],
        examples: [
          { en: 'Move into space.', pt: 'Movimente-se para o espaço livre.' },
          { en: 'Show for the ball on the left.', pt: 'Apareça para receber pela esquerda.' },
          { en: 'Give him support.', pt: 'Dê apoio a ele.' },
        ],
        dialogue: [
          { speaker: 'Coach', en: 'Do not stand still. Move into space.', pt: 'Não fique parado. Vá para o espaço livre.' },
          { speaker: 'Player', en: 'Should I stay wide?', pt: 'Eu devo ficar aberto?' },
          { speaker: 'Coach', en: 'Yes. Show for the ball and give support.', pt: 'Sim. Apareça para a bola e dê apoio.' },
          { speaker: 'Player', en: 'Okay.', pt: 'Certo.' },
        ],
        grammar: 'Do not + verbo pede para parar uma ação. Should I…? confirma a posição. Wide não leva a antes quando dizemos stay wide.',
        context: 'Correção de um meio-campista que fica parado após o passe.',
      },
      {
        key: 'l09-training-communication',
        title: 'Communication during training sessions',
        objectives: ['Chamar um companheiro.', 'Avisar que está livre.', 'Pedir calma no exercício.'],
        vocabulary: [
          { en: 'I am free', pt: 'Estou livre', usage: 'Avise que pode receber.' },
          { en: 'Man on', pt: 'Tem marcação', usage: 'Avise que um adversário está perto.' },
          { en: 'Time', pt: 'Tempo / segura', usage: 'No treino, peça para o portador não apressar.' },
          { en: 'Switch play', pt: 'Troque o lado da jogada', usage: 'Mudar a bola de um lado para o outro.' },
        ],
        examples: [
          { en: 'I am free on the right.', pt: 'Estou livre pela direita.' },
          { en: 'Man on. Turn away.', pt: 'Tem marcação. Gire para o outro lado.' },
          { en: 'Time. Then switch play.', pt: 'Segura. Depois troque o lado.' },
        ],
        dialogue: [
          { speaker: 'Player', en: 'I am free!', pt: 'Estou livre!' },
          { speaker: 'Teammate', en: 'Man on. Do not turn.', pt: 'Tem marcação. Não gire.' },
          { speaker: 'Coach', en: 'Good. Now switch play.', pt: 'Bom. Agora troque o lado.' },
          { speaker: 'Player', en: 'Pass is coming.', pt: 'O passe está vindo.' },
        ],
        grammar: 'Avisos de jogo são curtos e em voz alta. I am free informa estado. Man on é uma expressão fixa, não Man is on.',
        context: 'Rondo ou posse em que os atletas precisam se comunicar em inglês.',
      },
    ],
    quiz: [
      ['Can you say that again, please? serve para:', 'pedir repetição', 'encerrar o treino', 'marcar um gol', '0'],
      ['Move into space pede para:', 'ficar parado', 'ir ao espaço livre', 'sair do clube', '1'],
      ['Well done é:', 'uma correção dura', 'um elogio', 'um pedido de água', '1'],
      ['Man on avisa que:', 'o goleiro saiu', 'há um adversário por perto', 'o treino acabou', '1'],
      ['Switch play significa:', 'trocar o lado da jogada', 'trocar de clube', 'parar a bola', '0'],
    ],
  },
  {
    key: 'm4-matchday',
    title: 'MODULE 4 — Matchday communication',
    lessons: [
      {
        key: 'l10-pre-match',
        title: 'Pre-match instructions',
        objectives: ['Entender o plano antes do jogo.', 'Confirmar a própria função.', 'Perguntar uma dúvida sem interromper.'],
        vocabulary: [
          { en: 'start', pt: 'titular / começar', usage: 'You start significa que você começa jogando.' },
          { en: 'bench', pt: 'banco', usage: 'Onde ficam os reservas.' },
          { en: 'game plan', pt: 'plano de jogo', usage: 'A ideia principal da partida.' },
          { en: 'kickoff', pt: 'início da partida', usage: 'O apito inicial.' },
        ],
        examples: [
          { en: 'You start today.', pt: 'Você é titular hoje.' },
          { en: 'The game plan is simple: keep possession.', pt: 'O plano é simples: manter a posse.' },
          { en: 'Be ready before kickoff.', pt: 'Esteja pronto antes do apito inicial.' },
        ],
        dialogue: [
          { speaker: 'Coach', en: 'You start as a defender. Stay compact.', pt: 'Você começa como defensor. Fique compacto.' },
          { speaker: 'Player', en: 'Do I press their forward?', pt: 'Eu pressiono o atacante deles?' },
          { speaker: 'Coach', en: 'Only after our signal. That is the game plan.', pt: 'Só depois do nosso sinal. Esse é o plano.' },
          { speaker: 'Player', en: 'Understood. I will be ready at kickoff.', pt: 'Entendido. Estarei pronto no apito.' },
        ],
        grammar: 'You start today não precisa de to play no fim. Do I…? faz uma pergunta sim/não sobre a própria função.',
        context: 'Conversa individual no vestiário antes de entrar em campo.',
      },
      {
        key: 'l11-during-match',
        title: 'Communication during a match',
        objectives: ['Usar avisos curtos no jogo.', 'Pedir pressão.', 'Orientar a linha defensiva.'],
        vocabulary: [
          { en: 'Press the opponent', pt: 'Pressione o adversário', usage: 'Ir em direção a quem tem a bola.' },
          { en: 'Drop', pt: 'Recue', usage: 'A linha volta alguns metros.' },
          { en: 'Step up', pt: 'Suba a linha', usage: 'A defesa avança junta.' },
          { en: 'Leave it', pt: 'Deixa', usage: 'Não dispute essa bola.' },
        ],
        examples: [
          { en: 'Press the opponent.', pt: 'Pressione o adversário.' },
          { en: 'Drop! The ball is behind you.', pt: 'Recue! A bola está atrás de você.' },
          { en: 'Leave it for the goalkeeper.', pt: 'Deixa para o goleiro.' },
        ],
        dialogue: [
          { speaker: 'Captain', en: 'Step up! Hold the line.', pt: 'Sobe a linha! Segura a linha.' },
          { speaker: 'Coach', en: 'Now press the opponent.', pt: 'Agora pressione o adversário.' },
          { speaker: 'Defender', en: 'Drop! Leave it!', pt: 'Recua! Deixa!' },
          { speaker: 'Goalkeeper', en: 'I have it.', pt: 'É minha. / Eu fico com ela.' },
        ],
        grammar: 'Durante o jogo, uma ou duas palavras bastam. Press the opponent é a frase completa. I have it informa que o goleiro ficou com a bola.',
        context: 'Bola parada e reorganização no meio de uma partida.',
      },
      {
        key: 'l12-post-match',
        title: 'Post-match conversations and feedback',
        objectives: ['Ouvir um feedback simples.', 'Concordar ou pedir um exemplo.', 'Agradecer a correção.'],
        vocabulary: [
          { en: 'good performance', pt: 'boa atuação', usage: 'Elogio geral depois do jogo.' },
          { en: 'next time', pt: 'da próxima vez', usage: 'Introduz uma correção para o futuro.' },
          { en: 'I agree', pt: 'Eu concordo', usage: 'Aceitar o feedback.' },
          { en: 'Can you give me an example?', pt: 'Você pode me dar um exemplo?', usage: 'Pedir um lance concreto.' },
        ],
        examples: [
          { en: 'That was a good performance.', pt: 'Essa foi uma boa atuação.' },
          { en: 'Next time, pass earlier.', pt: 'Da próxima vez, passe mais cedo.' },
          { en: 'I agree. Thank you for the feedback.', pt: 'Concordo. Obrigado pelo retorno.' },
        ],
        dialogue: [
          { speaker: 'Coach', en: 'Good performance. Next time, shoot earlier.', pt: 'Boa atuação. Da próxima vez, finalize mais cedo.' },
          { speaker: 'Player', en: 'Can you give me an example?', pt: 'Você pode me dar um exemplo?' },
          { speaker: 'Coach', en: 'Yes. In the second half you waited too long.', pt: 'Sim. No segundo tempo você esperou demais.' },
          { speaker: 'Player', en: 'I agree. Thank you.', pt: 'Concordo. Obrigado.' },
        ],
        grammar: 'Next time, + imperativo aponta uma mudança futura sem humilhar. Too long significa tempo demais. I agree não leva with se o assunto já está claro, mas I agree with you também está correto.',
        context: 'Conversa breve no vestiário depois do apito final.',
      },
    ],
    quiz: [
      ['You start today significa:', 'você é titular', 'você vai para o banco', 'o jogo foi cancelado', '0'],
      ['Kickoff é:', 'o intervalo', 'o apito inicial', 'o cartão amarelo', '1'],
      ['Press the opponent pede para:', 'pressionar quem está com a bola', 'recuar até o gol', 'sair de campo', '0'],
      ['Leave it significa:', 'dispute forte', 'não vá nessa bola', 'chute de primeira', '1'],
      ['Next time introduz:', 'o placar', 'uma correção para a próxima vez', 'o nome do árbitro', '0'],
    ],
  },
  {
    key: 'm5-tactics',
    title: 'MODULE 5 — Tactical English',
    lessons: [
      {
        key: 'l13-formations',
        title: 'Formations and defensive organization',
        objectives: ['Ler uma formação simples.', 'Falar de linha e compactação.', 'Perguntar a própria referência.'],
        vocabulary: [
          { en: 'formation', pt: 'formação', usage: 'A distribuição numérica do time, como 4-3-3.' },
          { en: 'back line', pt: 'linha defensiva', usage: 'Os defensores alinhados.' },
          { en: 'compact', pt: 'compacto', usage: 'Pouca distância entre as linhas.' },
          { en: 'mark', pt: 'marcar', usage: 'Acompanhar um adversário.' },
        ],
        examples: [
          { en: 'We play in a 4-3-3.', pt: 'Nós jogamos num 4-3-3.' },
          { en: 'Keep the back line compact.', pt: 'Mantenha a linha defensiva compacta.' },
          { en: 'Mark the near forward.', pt: 'Marque o atacante mais próximo.' },
        ],
        dialogue: [
          { speaker: 'Analyst', en: 'Today the formation is 4-3-3.', pt: 'Hoje a formação é 4-3-3.' },
          { speaker: 'Player', en: 'Who do I mark?', pt: 'Quem eu marco?' },
          { speaker: 'Analyst', en: 'Mark the forward on your side. Stay compact.', pt: 'Marque o atacante do seu lado. Fique compacto.' },
          { speaker: 'Player', en: 'The back line stays together. Understood.', pt: 'A linha defensiva fica junta. Entendido.' },
        ],
        grammar: 'Números de formação se leem four-three-three. Who do I mark? pergunta a referência defensiva. On your side é o lado em que você está.',
        context: 'Reunião tática curta com a análise de desempenho.',
      },
      {
        key: 'l14-attacking',
        title: 'Attacking movements and transitions',
        objectives: ['Falar de transição.', 'Pedir amplitude.', 'Descrever uma ultrapassagem simples.'],
        vocabulary: [
          { en: 'transition', pt: 'transição', usage: 'A mudança de defesa para ataque, ou o contrário.' },
          { en: 'overlap', pt: 'ultrapassagem', usage: 'Um companheiro passa por fora de quem tem a bola.' },
          { en: 'width', pt: 'amplitude', usage: 'Usar os lados do campo.' },
          { en: 'through ball', pt: 'passe em profundidade', usage: 'Passe nas costas da defesa.' },
        ],
        examples: [
          { en: 'Win the ball and attack in transition.', pt: 'Recupere a bola e ataque na transição.' },
          { en: 'Give me an overlap.', pt: 'Faça a ultrapassagem.' },
          { en: 'Play a through ball.', pt: 'Dê um passe em profundidade.' },
        ],
        dialogue: [
          { speaker: 'Coach', en: 'After we win the ball, attack fast.', pt: 'Depois que recuperarmos a bola, ataque rápido.' },
          { speaker: 'Winger', en: 'Do you want width or a through ball?', pt: 'Você quer amplitude ou passe em profundidade?' },
          { speaker: 'Coach', en: 'First width. Then the overlap.', pt: 'Primeiro amplitude. Depois a ultrapassagem.' },
          { speaker: 'Winger', en: 'I will stay wide.', pt: 'Eu vou ficar aberto.' },
        ],
        grammar: 'After we win the ball situa o momento. First… then… organiza duas ações. Width não pede artigo aqui: First width.',
        context: 'Explicação de uma transição ofensiva no intervalo.',
      },
      {
        key: 'l15-analysis',
        title: 'Tactical analysis and performance vocabulary',
        objectives: ['Comentar um lance com frases curtas.', 'Usar palavras de desempenho.', 'Pedir para ver o lance de novo.'],
        vocabulary: [
          { en: 'chance', pt: 'chance / oportunidade', usage: 'Uma ocasião clara de gol.' },
          { en: 'decision', pt: 'decisão', usage: 'A escolha entre passar, chutar ou conduzir.' },
          { en: 'positioning', pt: 'posicionamento', usage: 'O lugar do corpo e do jogador no lance.' },
          { en: 'Can we see that again?', pt: 'Podemos ver isso de novo?', usage: 'Peça para repetir o vídeo.' },
        ],
        examples: [
          { en: 'That was a good chance.', pt: 'Essa foi uma boa chance.' },
          { en: 'The decision was late.', pt: 'A decisão foi tardia.' },
          { en: 'Your positioning was correct.', pt: 'O seu posicionamento estava correto.' },
        ],
        dialogue: [
          { speaker: 'Analyst', en: 'Look at this chance.', pt: 'Olhe esta chance.' },
          { speaker: 'Player', en: 'Can we see that again?', pt: 'Podemos ver isso de novo?' },
          { speaker: 'Analyst', en: 'Yes. The decision is good, but the pass is late.', pt: 'Sim. A decisão é boa, mas o passe sai tarde.' },
          { speaker: 'Player', en: 'My positioning was okay. The pass was not.', pt: 'Meu posicionamento estava certo. O passe, não.' },
        ],
        grammar: 'That was descreve um lance que já acabou. But contrasta duas ideias. Can we…? inclui o grupo, não só você.',
        context: 'Revisão de vídeo entre analista e atleta, sem julgamento clínico.',
      },
    ],
    quiz: [
      ['4-3-3 é uma:', 'formação', 'contusão', 'viagem', '0'],
      ['Compact pede linhas:', 'muito afastadas', 'próximas entre si', 'fora do campo', '1'],
      ['Through ball é:', 'passe em profundidade', 'tiro de meta', 'cartão', '0'],
      ['Overlap é:', 'uma ultrapassagem por fora', 'uma falta', 'o intervalo', '0'],
      ['Can we see that again? pede para:', 'apagar o vídeo', 'repetir o lance', 'trocar de atleta', '1'],
    ],
  },
  {
    key: 'm6-health',
    title: 'MODULE 6 — Health and performance',
    lessons: [
      {
        key: 'l16-body-injury',
        title: 'Body parts and basic injury vocabulary',
        objectives: ['Nomear partes do corpo usadas no futebol.', 'Dizer onde dói, sem diagnosticar.', 'Pedir ajuda da equipe de saúde.'],
        vocabulary: [
          { en: 'ankle', pt: 'tornozelo', usage: 'Articulação do pé.' },
          { en: 'knee', pt: 'joelho', usage: 'Articulação da perna.' },
          { en: 'It hurts', pt: 'Está doendo', usage: 'Informe dor. Não dê diagnóstico.' },
          { en: 'I need the physio', pt: 'Eu preciso do fisioterapeuta', usage: 'Peça o profissional certo.' },
        ],
        examples: [
          { en: 'My ankle hurts.', pt: 'Meu tornozelo está doendo.' },
          { en: 'It hurts when I run.', pt: 'Dói quando eu corro.' },
          { en: 'I need the physio, please.', pt: 'Eu preciso do fisioterapeuta, por favor.' },
        ],
        dialogue: [
          { speaker: 'Player', en: 'My knee hurts.', pt: 'Meu joelho está doendo.' },
          { speaker: 'Coach', en: 'Stop. Where does it hurt?', pt: 'Pare. Onde dói?' },
          { speaker: 'Player', en: 'Here. It hurts when I turn.', pt: 'Aqui. Dói quando eu giro.' },
          { speaker: 'Coach', en: 'Okay. We will call the physio.', pt: 'Certo. Vamos chamar o fisioterapeuta.' },
        ],
        grammar: 'My + parte do corpo + hurts. Where does it hurt? localiza a dor. Este curso não ensina diagnóstico. A frase apenas comunica o que a pessoa sente.',
        context: 'Um atleta interrompe o exercício e avisa a comissão.',
      },
      {
        key: 'l17-fitness',
        title: 'Fitness, recovery and training intensity',
        objectives: ['Falar de cansaço e recuperação.', 'Entender intensidade.', 'Dizer que precisa de água ou pausa.'],
        vocabulary: [
          { en: 'tired', pt: 'cansado', usage: 'Estado depois de um esforço.' },
          { en: 'recovery', pt: 'recuperação', usage: 'O período para o corpo voltar.' },
          { en: 'easy', pt: 'leve', usage: 'Intensidade baixa.' },
          { en: 'hard', pt: 'forte / intenso', usage: 'Intensidade alta.' },
        ],
        examples: [
          { en: 'I am tired, but I can finish.', pt: 'Estou cansado, mas consigo terminar.' },
          { en: 'This block is hard. The next one is easy.', pt: 'Este bloco é forte. O próximo é leve.' },
          { en: 'Recovery is tomorrow morning.', pt: 'A recuperação é amanhã de manhã.' },
        ],
        dialogue: [
          { speaker: 'Coach', en: 'How is the intensity?', pt: 'Como está a intensidade?' },
          { speaker: 'Player', en: 'It is hard. I am tired.', pt: 'Está forte. Eu estou cansado.' },
          { speaker: 'Coach', en: 'Drink water. The next action is easy.', pt: 'Beba água. A próxima ação é leve.' },
          { speaker: 'Player', en: 'Okay. I understand the recovery plan.', pt: 'Certo. Eu entendo o plano de recuperação.' },
        ],
        grammar: 'I am tired descreve estado. It is hard descreve o exercício, não a pessoa. But liga duas ideias contrárias.',
        context: 'Ajuste de carga no treino, sem dados clínicos.',
      },
      {
        key: 'l18-medical-staff',
        title: 'Communicating with medical and performance staff',
        objectives: ['Falar com fisioterapeuta e preparação física.', 'Dizer o que consegue fazer.', 'Combinar o retorno ao treino sem prometer prazo médico.'],
        vocabulary: [
          { en: 'physiotherapist', pt: 'fisioterapeuta', usage: 'Profissional de fisioterapia. Physio é a forma curta.' },
          { en: 'I can train', pt: 'Eu posso treinar', usage: 'Diga apenas o que foi autorizado.' },
          { en: 'modified session', pt: 'treino adaptado', usage: 'Sessão com limite combinado.' },
          { en: 'I will follow the plan', pt: 'Eu vou seguir o plano', usage: 'Compromisso com a orientação recebida.' },
        ],
        examples: [
          { en: 'I can train, but it is a modified session.', pt: 'Eu posso treinar, mas é um treino adaptado.' },
          { en: 'The physiotherapist explained the plan.', pt: 'O fisioterapeuta explicou o plano.' },
          { en: 'I will follow the plan.', pt: 'Eu vou seguir o plano.' },
        ],
        dialogue: [
          { speaker: 'Physio', en: 'Today you can train with the group, with limits.', pt: 'Hoje você pode treinar com o grupo, com limites.' },
          { speaker: 'Player', en: 'Is it a modified session?', pt: 'É um treino adaptado?' },
          { speaker: 'Physio', en: 'Yes. No hard sprints.', pt: 'Sim. Sem tiros fortes.' },
          { speaker: 'Player', en: 'I will follow the plan.', pt: 'Eu vou seguir o plano.' },
        ],
        grammar: 'Can expressa permissão ou capacidade. No + substantivo proíbe algo: No hard sprints. Não invente diagnóstico em inglês nem em português.',
        context: 'Alinhamento curto entre atleta e fisioterapia antes do campo.',
      },
    ],
    quiz: [
      ['My ankle hurts informa:', 'dor no tornozelo', 'o número da camisa', 'a formação', '0'],
      ['Physio é a forma curta de:', 'fisioterapeuta', 'goleiro', 'árbitro', '0'],
      ['I am tired significa:', 'estou cansado', 'estou lesionado para sempre', 'estou titular', '0'],
      ['Modified session é:', 'treino adaptado', 'jogo oficial', 'entrevista', '1'.replace('1', '0')],
      ['I will follow the plan assume:', 'ignorar a orientação', 'seguir o plano combinado', 'diagnosticar um colega', '1'],
    ],
  },
  {
    key: 'm7-international',
    title: 'MODULE 7 — International football',
    lessons: [
      {
        key: 'l19-travel',
        title: 'Travel, airports and hotels',
        objectives: ['Se virar no aeroporto e no hotel.', 'Pedir o quarto e o horário.', 'Dizer que viaja com a equipe.'],
        vocabulary: [
          { en: 'passport', pt: 'passaporte', usage: 'Documento de viagem.' },
          { en: 'gate', pt: 'portão', usage: 'O portão de embarque.' },
          { en: 'reservation', pt: 'reserva', usage: 'A reserva do hotel.' },
          { en: 'What time is breakfast?', pt: 'A que horas é o café da manhã?', usage: 'Pergunta de horário no hotel.' },
        ],
        examples: [
          { en: 'I travel with the team.', pt: 'Eu viajo com a equipe.' },
          { en: 'The gate is B12.', pt: 'O portão é o B12.' },
          { en: 'We have a reservation for the club.', pt: 'Nós temos uma reserva para o clube.' },
        ],
        dialogue: [
          { speaker: 'Staff', en: 'Passport, please. What time is the flight?', pt: 'Passaporte, por favor. A que horas é o voo?' },
          { speaker: 'Player', en: 'At seven. Which gate?', pt: 'Às sete. Qual portão?' },
          { speaker: 'Staff', en: 'Gate B12. At the hotel, breakfast is at eight.', pt: 'Portão B12. No hotel, o café é às oito.' },
          { speaker: 'Player', en: 'Thank you. I travel with the team.', pt: 'Obrigado. Eu viajo com a equipe.' },
        ],
        grammar: 'What time is…? pergunta horário. Which gate? escolhe entre portões. At seven e at eight usam at para horas.',
        context: 'Deslocamento de uma equipe para um jogo fora.',
      },
      {
        key: 'l20-meetings',
        title: 'Professional meetings and introductions',
        objectives: ['Entrar numa reunião.', 'Apresentar sua função em uma frase.', 'Pedir para alguém repetir o nome.'],
        vocabulary: [
          { en: 'meeting', pt: 'reunião', usage: 'Encontro profissional.' },
          { en: 'Let me introduce myself', pt: 'Deixe-me me apresentar', usage: 'Abertura formal curta.' },
          { en: 'Sorry, could you repeat your name?', pt: 'Desculpe, você pode repetir seu nome?', usage: 'Pedido educado.' },
          { en: 'agenda', pt: 'pauta', usage: 'Os assuntos da reunião.' },
        ],
        examples: [
          { en: 'Let me introduce myself. I am the analyst.', pt: 'Deixe-me me apresentar. Eu sou o analista.' },
          { en: 'Sorry, could you repeat your name?', pt: 'Desculpe, você pode repetir seu nome?' },
          { en: 'The meeting starts with the agenda.', pt: 'A reunião começa pela pauta.' },
        ],
        dialogue: [
          { speaker: 'Executive', en: 'Welcome to the meeting.', pt: 'Bem-vindos à reunião.' },
          { speaker: 'Analyst', en: 'Let me introduce myself. I am Beatriz, the analyst.', pt: 'Deixe-me me apresentar. Eu sou a Beatriz, a analista.' },
          { speaker: 'Partner', en: 'Sorry, could you repeat your name?', pt: 'Desculpe, você pode repetir seu nome?' },
          { speaker: 'Analyst', en: 'Beatriz. I prepared the agenda.', pt: 'Beatriz. Eu preparei a pauta.' },
        ],
        grammar: 'Could you…? é mais educado que Can you…? em reuniões. Let me introduce myself vem antes do nome.',
        context: 'Reunião com um parceiro ou com a diretoria de outro clube.',
      },
      {
        key: 'l21-media',
        title: 'Interviews, media and professional communication',
        objectives: ['Responder uma pergunta simples de imprensa.', 'Não inventar informação.', 'Encerrar com educação.'],
        vocabulary: [
          { en: 'interview', pt: 'entrevista', usage: 'Conversa com a imprensa.' },
          { en: 'We played well', pt: 'Nós jogamos bem', usage: 'Comentário geral, sem detalhe confidencial.' },
          { en: 'I prefer not to talk about that', pt: 'Prefiro não falar sobre isso', usage: 'Limite educado.' },
          { en: 'Thank you for your time', pt: 'Obrigado pelo seu tempo', usage: 'Encerramento profissional.' },
        ],
        examples: [
          { en: 'We played well as a team.', pt: 'Nós jogamos bem como equipe.' },
          { en: 'I prefer not to talk about that.', pt: 'Prefiro não falar sobre isso.' },
          { en: 'Thank you for your time.', pt: 'Obrigado pelo seu tempo.' },
        ],
        dialogue: [
          { speaker: 'Reporter', en: 'How was the match?', pt: 'Como foi a partida?' },
          { speaker: 'Player', en: 'We played well. The team worked hard.', pt: 'Nós jogamos bem. A equipe trabalhou muito.' },
          { speaker: 'Reporter', en: 'Can you talk about the injury?', pt: 'Você pode falar sobre a lesão?' },
          { speaker: 'Player', en: 'I prefer not to talk about that. Thank you for your time.', pt: 'Prefiro não falar sobre isso. Obrigado pelo seu tempo.' },
        ],
        grammar: 'How was the match? usa o passado was. I prefer not to + verbo recusa um assunto sem ser grosseiro. Não comente diagnóstico, contrato ou valor.',
        context: 'Zona mista depois do jogo.',
      },
    ],
    quiz: [
      ['Gate no aeroporto é:', 'o portão', 'a bola', 'a formação', '0'],
      ['What time is breakfast? pergunta:', 'o horário', 'o país', 'a posição', '0'],
      ['Could you repeat your name? é um pedido:', 'grosseiro', 'educado', 'tático de pressão', '1'],
      ['Agenda na reunião é:', 'a pauta', 'o tornozelo', 'o banco', '0'],
      ['I prefer not to talk about that serve para:', 'recusar um assunto com educação', 'pedir a bola', 'mudar de hotel', '0'],
    ],
  },
  {
    key: 'm8-practical',
    title: 'MODULE 8 — Practical English',
    lessons: [
      {
        key: 'l22-conversations',
        title: 'Practical football conversations',
        objectives: ['Juntar apresentação, posição e pedido tático.', 'Responder em frases curtas.', 'Manter uma conversa de quatro falas.'],
        vocabulary: [
          { en: 'Let us start', pt: 'Vamos começar', usage: 'Convite para iniciar. Let\'s start é a forma falada.' },
          { en: 'on my way', pt: 'estou a caminho', usage: 'Avise que você está indo.' },
          { en: 'same plan', pt: 'o mesmo plano', usage: 'Confirme que a ideia não mudou.' },
          { en: 'any questions?', pt: 'alguma pergunta?', usage: 'Abra espaço para dúvida.' },
        ],
        examples: [
          { en: 'I am a midfielder and I am on my way.', pt: 'Eu sou meio-campista e estou a caminho.' },
          { en: 'Let us start. Same plan.', pt: 'Vamos começar. O mesmo plano.' },
          { en: 'Any questions before we go to the pitch?', pt: 'Alguma pergunta antes de irmos ao campo?' },
        ],
        dialogue: [
          { speaker: 'Coach', en: 'Good morning. Any questions?', pt: 'Bom dia. Alguma pergunta?' },
          { speaker: 'Player', en: 'No. I play as a midfielder. Same plan?', pt: 'Não. Eu jogo como meio-campista. O mesmo plano?' },
          { speaker: 'Coach', en: 'Yes. Keep possession and move into space.', pt: 'Sim. Mantenha a posse e vá para o espaço livre.' },
          { speaker: 'Player', en: 'Understood. I am on my way.', pt: 'Entendido. Estou a caminho.' },
        ],
        grammar: 'Junte ideias que você já sabe com and. Any questions? pode ficar sozinha. A resposta curta No ou Yes vem antes da frase completa.',
        context: 'Chegada ao treino e confirmação do plano do dia.',
      },
      {
        key: 'l23-review',
        title: 'Vocabulary and grammar review',
        objectives: ['Revisar ordens, apresentações e perguntas.', 'Escolher a frase certa para a situação.', 'Corrigir um erro comum.'],
        vocabulary: [
          { en: 'imperative', pt: 'imperativo', usage: 'A forma de ordem: Pass, Press, Listen.' },
          { en: 'question', pt: 'pergunta', usage: 'What, Where, How old, Can you.' },
          { en: 'past', pt: 'passado', usage: 'We played, That was, The decision was late.' },
          { en: 'polite request', pt: 'pedido educado', usage: 'Please, Could you, Can you say that again.' },
        ],
        examples: [
          { en: 'Press the opponent. That is an imperative.', pt: 'Pressione o adversário. Isso é um imperativo.' },
          { en: 'Where are you from? That is a question.', pt: 'De onde você é? Isso é uma pergunta.' },
          { en: 'We played well. That is the past.', pt: 'Nós jogamos bem. Isso é passado.' },
        ],
        dialogue: [
          { speaker: 'Coach', en: 'Which sentence is an order? Pass the ball, or I am tired?', pt: 'Qual frase é uma ordem? Passe a bola, ou Eu estou cansado?' },
          { speaker: 'Player', en: 'Pass the ball.', pt: 'Passe a bola.' },
          { speaker: 'Coach', en: 'Good. And a polite request?', pt: 'Bom. E um pedido educado?' },
          { speaker: 'Player', en: 'Could you say that again, please?', pt: 'Você poderia dizer isso de novo, por favor?' },
        ],
        grammar: 'Ordem: verbo sem to e sem you. Pedido educado: Could you + verbo. Passado de play neste nível: played. I am descreve agora; We played descreve o jogo que acabou.',
        context: 'Revisão guiada antes da avaliação final.',
      },
      {
        key: 'l24-final-preparation',
        title: 'Final preparation and practical assessment',
        objectives: [
          'Revisar os oito módulos em situações reais.',
          'Saber o que a avaliação final pede.',
          'Entrar na prova só depois das aulas obrigatórias.',
        ],
        vocabulary: [
          { en: 'assessment', pt: 'avaliação', usage: 'A prova do curso, não uma avaliação médica.' },
          { en: 'passing score', pt: 'nota mínima', usage: 'Neste curso, 70%.' },
          { en: 'try again', pt: 'tentar de novo', usage: 'A política de nova tentativa continua valendo.' },
          { en: 'certificate', pt: 'certificado', usage: 'Documento interno de conclusão. Não é proficiência oficial nem CEFR.' },
        ],
        examples: [
          { en: 'The passing score is seventy percent.', pt: 'A nota mínima é setenta por cento.' },
          { en: 'Complete the lessons before the assessment.', pt: 'Conclua as aulas antes da avaliação.' },
          { en: 'The certificate is for course completion only.', pt: 'O certificado é apenas de conclusão do curso.' },
        ],
        dialogue: [
          { speaker: 'Coordinator', en: 'Are you ready for the assessment?', pt: 'Você está pronto para a avaliação?' },
          { speaker: 'Learner', en: 'I finished the lessons. What is the passing score?', pt: 'Eu terminei as aulas. Qual é a nota mínima?' },
          { speaker: 'Coordinator', en: 'Seventy percent. You can try again if needed.', pt: 'Setenta por cento. Você pode tentar de novo se precisar.' },
          { speaker: 'Learner', en: 'Understood. The certificate is not an official language diploma.', pt: 'Entendido. O certificado não é um diploma oficial de idioma.' },
        ],
        grammar: 'Before the assessment situa a condição. If needed significa “se for preciso”. Not nega a frase inteira: is not an official diploma.',
        context: 'Orientação final da coordenação de desenvolvimento antes da prova.',
      },
    ],
    quiz: [
      ['Let us start convida a:', 'começar', 'cancelar a viagem', 'esconder a bola', '0'],
      ['Pass the ball é:', 'uma ordem', 'uma pergunta de idade', 'um diagnóstico', '0'],
      ['Could you say that again? é:', 'pedido educado', 'formação 4-3-3', 'nome de país', '0'],
      ['We played well está no:', 'passado', 'futuro distante', 'imperativo', '0'],
      ['O certificado deste curso:', 'comprova proficiência CEFR', 'registra a conclusão interna do curso', 'substitui um diploma universitário', '1'],
    ],
  },
];

function rotateMc(correct: string, wrongs: string[], shift: number) {
  const options = [correct, ...wrongs];
  const moved = options.map((_, index) => options[(index + shift) % options.length]);
  return { options: moved, answer: moved.indexOf(correct) };
}

function lessonManifest(input: LessonInput, sortOrder: number) {
  const [a, b, c, d] = input.vocabulary;
  const shift = sortOrder % 3;
  const mc = rotateMc(a.pt, [b.pt, c.pt], shift);
  const matchAnswer = { [a.en]: a.pt, [b.en]: b.pt };
  const exercises = [
    {
      id: `${input.key}-mc`,
      type: 'mc' as const,
      prompt: `O que significa "${a.en}"?`,
      options: mc.options,
      answer: mc.answer,
      explanation: `${a.en} significa "${a.pt}". ${a.usage}`,
    },
    {
      id: `${input.key}-tf`,
      type: 'tf' as const,
      prompt: `"${b.en}" significa "${b.pt}".`,
      answer: true,
      explanation: `A frase está correta. ${b.usage}`,
    },
    {
      id: `${input.key}-fill`,
      type: 'fill' as const,
      prompt: `Complete em inglês: "${c.pt}" → _____`,
      answer: c.en,
      explanation: `A forma em inglês é "${c.en}". ${c.usage}`,
    },
    {
      id: `${input.key}-match`,
      type: 'match_en_pt' as const,
      prompt: 'Ligue a expressão em inglês à tradução.',
      lefts: [a.en, b.en],
      rights: [b.pt, a.pt],
      answer: matchAnswer,
      explanation: `${a.en} = ${a.pt}. ${b.en} = ${b.pt}.`,
    },
    {
      id: `${input.key}-match-pt`,
      type: 'match_pt_en' as const,
      prompt: 'Ligue a frase em português ao inglês.',
      lefts: [d.pt, c.pt],
      rights: [c.en, d.en],
      answer: { [d.pt]: d.en, [c.pt]: c.en },
      explanation: `${d.pt} = ${d.en}. ${c.pt} = ${c.en}.`,
    },
  ];
  const dialogue = input.dialogue
    .map((line) => `<p><strong>${line.speaker}:</strong> ${line.en}<br/><span>${line.pt}</span></p>`)
    .join('');
  return {
    contentKey: input.key,
    title: input.title,
    sortOrder,
    lessonType: 'TEXT' as const,
    estimatedMinutes: 20,
    contentHtml: `<p>${input.context}</p><p>${input.grammar}</p>${dialogue}<p>Responda os exercícios desta aula antes de marcá-la como concluída.</p>`,
    live: {
      academy: {
        objectives: input.objectives,
        vocabulary: input.vocabulary,
        examples: input.examples,
        dialogue: input.dialogue,
        grammar: input.grammar,
        context: input.context,
        exercises,
      },
    },
  };
}

function quizLesson(moduleKey: string, title: string, sortOrder: number, rows: string[][], passing = FOOTBALL_PASSING_SCORE) {
  return {
    contentKey: `${moduleKey}-quiz`,
    title,
    sortOrder,
    lessonType: 'QUIZ' as const,
    estimatedMinutes: 10,
    contentHtml: '<p>Avaliação do módulo. A nota é calculada no servidor. A nota mínima é 70%.</p>',
    quiz: {
      passingScore: passing,
      maxAttempts: 3,
      questions: rows.map((row, index) => ({
        contentKey: `${moduleKey}-q${index + 1}`,
        sortOrder: index,
        question: row[0],
        options: [row[1], row[2], row[3]],
        correctIndex: Number(row[4]),
      })),
    },
  };
}

const FINAL_ROWS: string[][] = [
  ['Good morning é usado:', 'pela manhã', 'só à noite', 'apenas no gol', '0'],
  ['My name is… apresenta:', 'o seu nome', 'a formação', 'o portão', '0'],
  ['I am from Brazil informa:', 'o país', 'a dor no joelho', 'o banco', '0'],
  ['I am a player informa:', 'a função', 'o horário do voo', 'a posse de bola', '0'],
  ['Goalkeeper é:', 'goleiro', 'atacante', 'árbitro', '0'],
  ['Pitch é:', 'o campo', 'o passaporte', 'a pauta', '0'],
  ['Keep possession pede para:', 'manter a posse', 'entregar a bola', 'parar o jogo', '0'],
  ['Move into space pede:', 'ir ao espaço livre', 'ficar parado', 'sair do hotel', '1'.replace('1', '0')],
  ['Man on avisa:', 'marcação próxima', 'café da manhã', 'entrevista encerrada', '0'],
  ['You start today significa:', 'você é titular', 'você está lesionado', 'você viaja sozinho', '0'],
  ['Press the opponent pede:', 'pressão no adversário', 'recuo obrigatório', 'silêncio', '0'],
  ['Next time introduz:', 'uma correção futura', 'o passaporte', 'o número da camisa', '0'],
  ['Back line é:', 'a linha defensiva', 'o portão do aeroporto', 'a entrevista', '0'],
  ['Through ball é:', 'passe em profundidade', 'treino adaptado', 'pedido de nome', '0'],
  ['My knee hurts informa:', 'dor no joelho', 'boa atuação', 'reserva de hotel', '0'],
  ['Modified session é:', 'treino adaptado', 'formação 4-3-3', 'zona mista', '0'],
  ['Gate é:', 'portão de embarque', 'grande área', 'meio-campista', '0'],
  ['Could you repeat your name? é:', 'pedido educado', 'ordem de chute', 'diagnóstico', '0'],
  ['I prefer not to talk about that:', 'limita um assunto', 'pede a bola', 'marca o adversário', '0'],
  ['O certificado deste curso:', 'é conclusão interna, sem CEFR', 'é diploma oficial de proficiência', 'substitui a avaliação médica', '0'],
];

export function buildFootballEnglishManifest(): LearningContentManifest {
  return {
    manifestId: FOOTBALL_ENGLISH_CONTENT_KEY,
    manifestVersion: '1.0.0',
    course: {
      contentKey: FOOTBALL_ENGLISH_CONTENT_KEY,
      title: 'English for Football Professionals',
      subtitle: 'Inglês aplicado ao futebol',
      description:
        'Curso interno de inglês introdutório para atletas, comissão, análise, fisioterapia, executivos e administração. Nível iniciante. Não é certificação CEFR nem proficiência oficial. Carga das 24 aulas: 8 horas, mais as avaliações. Nota mínima: 70%.',
      category: 'Inglês',
      status: 'published',
      tenantId: null,
      methodology: 'LIVE',
    },
    modules: MODULES.map((module, moduleIndex) => ({
      contentKey: module.key,
      title: module.title,
      sortOrder: moduleIndex,
      lessons: [
        ...module.lessons.map((lesson, lessonIndex) => lessonManifest(lesson, lessonIndex)),
        quizLesson(module.key, `Avaliação — ${module.title.replace(/^MODULE \\d+ — /, '')}`, module.lessons.length, module.quiz),
      ],
    })).concat([
      {
        contentKey: 'final-assessment',
        title: 'Final assessment',
        sortOrder: MODULES.length,
        lessons: [
          quizLesson(
            'final',
            'Final assessment',
            0,
            FINAL_ROWS,
            FOOTBALL_PASSING_SCORE,
          ),
        ],
      },
    ]),
  };
}
