const express = require('express');
const mysql = require('mysql2');
const cors = require('cors');
const path = require('path');
const nodemailer = require('nodemailer');
const crypto = require('crypto');

const app = express();
app.use(express.static(path.join(__dirname)));
app.use(cors());
app.use(express.json());

// Conexão com o banco de dados MySQL usando POOL (Evita que o banco desconecte sozinho no Railway)
const db = mysql.createPool({
    // Lê as variáveis nativas do Railway (MYSQLHOST) ou as suas antigas (DB_HOST)
    host: process.env.MYSQLHOST || process.env.DB_HOST || 'localhost',
    user: process.env.MYSQLUSER || process.env.DB_USER || 'root',
    password: process.env.MYSQLPASSWORD || process.env.DB_PASSWORD || '1234', 
    database: process.env.MYSQLDATABASE || process.env.DB_NAME || 'portal_vagas',
    port: process.env.MYSQLPORT || process.env.DB_PORT || 3306,
    waitForConnections: true,
    connectionLimit: 10,
    queueLimit: 0
});

// Testa a conexão do Pool e cria a tabela se não existir
db.getConnection((erro, connection) => {
    if (erro) {
        console.error('Erro ao conectar com o banco:', erro);
        return;
    }
    console.log('Conectado ao MySQL com sucesso na nuvem!');
    
    // Cria a tabela automaticamente caso seja um banco novo
    const sqlCriarTabela = `
        CREATE TABLE IF NOT EXISTS vagas (
            id INT AUTO_INCREMENT PRIMARY KEY,
            titulo VARCHAR(255) NOT NULL,
            empresa VARCHAR(255) NOT NULL,
            localizacao VARCHAR(255) DEFAULT 'Brasil',
            salario VARCHAR(255),
            email_contato VARCHAR(255),
            introducao TEXT,
            requisitos TEXT,
            atividades TEXT,
            descricao TEXT,
            data_publicacao DATETIME DEFAULT CURRENT_TIMESTAMP
        )
    `;
    
    connection.query(sqlCriarTabela, (err) => {
        if (err) console.error('Erro ao criar tabela:', err);
        else console.log('Tabela "vagas" verificada/criada com sucesso!');
    });

    connection.release(); // Libera a conexão
});

// Rota para buscar vagas pela barra de pesquisa
app.get('/buscar', (req, res) => {
    const termo = req.query.q;
    const valor = `%${termo}%`;
    const sql = 'SELECT * FROM vagas WHERE titulo LIKE ? OR empresa LIKE ? ORDER BY data_publicacao DESC';
    
    db.query(sql, [valor, valor], (err, results) => {
        if (err) {
            return res.status(500).json({ erro: 'Erro no banco de dados' });
        }
        res.json(results);
    });
});

// Rota para buscar as vagas
app.get('/vagas', (req, res) => {
    const comandoSQL = 'SELECT * FROM vagas ORDER BY data_publicacao DESC';
    
    db.query(comandoSQL, (erro, resultados) => {
        if (erro) {
            res.status(500).send('Erro ao buscar as vagas');
            return;
        }
        res.json(resultados); 
    });
});

// Rota para cadastrar uma nova vaga no formato editorial
app.post('/vagas', exigirAdmin, (req, res) => {
    const { titulo, empresa, localizacao, salario, email_contato, introducao, requisitos, atividades } = req.body;
    
    // Incluímos a coluna 'descricao' recebendo a introdução para satisfazer o banco antigo
    const sql = `INSERT INTO vagas (titulo, empresa, localizacao, salario, email_contato, introducao, requisitos, atividades, descricao, data_publicacao) 
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NOW())`;
                 
    const valores = [
        titulo, 
        empresa, 
        localizacao || 'Brasil', 
        salario || null, 
        email_contato, 
        introducao, 
        requisitos, 
        atividades,
        introducao // 👈 Preenche a descrição antiga automaticamente com o texto da introdução
    ];

    db.query(sql, valores, (err, result) => {
        if (err) {
            console.error('Erro ao cadastrar vaga:', err);
            return res.status(500).json({ erro: 'Erro ao salvar a vaga no banco de dados' });
        }
        res.json({ mensagem: 'Vaga cadastrada com sucesso!', id: result.insertId });
    });
});

// Configuração do transportador de e-mail (Usando o Gmail)
const transporter = nodemailer.createTransport({
    service: 'gmail',
    auth: {
        user: 'techcontato777@gmail.com',      
        pass: 'hsbq xeko pkbb sgoo' 
    }
});

// Rota para processar o formulário de contato
app.post('/contato', (req, res) => {
    const { nome, email, assunto, mensagem } = req.body;

    const mailOptions = {
        from: email,
        to: 'techcontato777@gmail.com',
        subject: `[Portal Vagas] Nova mensagem de: ${nome} (${assunto})`,
        text: `Você recebeu uma nova mensagem pelo site Emprega Brasil:\n\nNome: ${nome}\nE-mail de Contato: ${email}\nAssunto: ${assunto}\n\nMensagem:\n${mensagem}`
    };

    transporter.sendMail(mailOptions, (error, info) => {
        if (error) {
            console.error('Erro ao enviar e-mail:', error);
            return res.status(500).json({ erro: 'Erro ao enviar o e-mail.' });
        }
        res.json({ mensagem: 'Mensagem enviada com sucesso por e-mail!' });
    });
});

// Rota pública para empresas SOLICITAREM anúncio
app.post('/solicitar-vaga', (req, res) => {
    const { titulo, empresa, localizacao, salario, email_contato, introducao, requisitos, atividades } = req.body;

    const mailOptions = {
        from: email_contato,
        to: 'techcontato777@gmail.com',
        subject: `[Nova Solicitação de Vaga] ${titulo} - ${empresa}`,
        text: `Uma empresa solicitou a publicação de uma vaga no portal:\n\nEmpresa: ${empresa}\nCargo: ${titulo}\nLocal: ${localizacao}\nSalário: ${salario || 'A combinar'}\nE-mail: ${email_contato}\n\nIntrodução:\n${introducao}\n\nRequisitos:\n${requisitos}\n\nAtividades:\n${atividades}`
    };

    transporter.sendMail(mailOptions, (error, info) => {
        if (error) {
            console.error('Erro ao enviar solicitação:', error);
            return res.status(500).json({ erro: 'Erro ao enviar solicitação por e-mail.' });
        }
        res.json({ mensagem: 'Solicitação enviada com sucesso para a administração do portal!' });
    });
});

// Rota para EDITAR uma vaga existente (Update)
app.put('/vagas/:id', exigirAdmin, (req, res) => {
    const id = req.params.id;
    const { titulo, empresa, localizacao, salario, email_contato, introducao, requisitos, atividades } = req.body;

    const sql = `UPDATE vagas SET titulo = ?, empresa = ?, localizacao = ?, salario = ?, email_contato = ?, introducao = ?, requisitos = ?, atividades = ? WHERE id = ?`;
    const valores = [titulo, empresa, localizacao, salario, email_contato, introducao, requisitos, atividades, id];

    db.query(sql, valores, (err, result) => {
        if (err) {
            console.error('Erro ao atualizar vaga:', err);
            return res.status(500).json({ erro: 'Erro ao atualizar no banco de dados' });
        }
        res.json({ mensagem: 'Vaga atualizada com sucesso!' });
    });
});

// Rota para EXCLUIR uma vaga (Delete)
app.delete('/vagas/:id', exigirAdmin, (req, res) => {
    const id = req.params.id;
    const sql = 'DELETE FROM vagas WHERE id = ?';
    
    db.query(sql, [id], (err, result) => {
        if (err) {
            console.error('Erro ao excluir vaga:', err);
            return res.status(500).json({ erro: 'Erro ao excluir vaga' });
        }
        res.json({ mensagem: 'Vaga excluída com sucesso!' });
    });
});

// Rota para buscar os detalhes de uma vaga específica pelo ID
app.get('/vagas/:id', (req, res) => {
    const id = req.params.id;
    const sql = 'SELECT * FROM vagas WHERE id = ?';
    
    db.query(sql, [id], (err, results) => {
        if (err) {
            console.error('Erro ao buscar vaga:', err);
            return res.status(500).json({ erro: 'Erro no servidor' });
        }
        if (results.length === 0) {
            return res.status(404).json({ erro: 'Vaga não encontrada' });
        }
        res.json(results[0]);
    });
});

// ==================
// AUTENTICAÇÃO ADMIN
// ==================
const ADMIN_USER = process.env.ADMIN_USER || 'admin';
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD;
const SESSION_SECRET = process.env.ADMIN_SESSION_SECRET || ADMIN_PASSWORD || 'altere-esta-chave-em-producao';
const COOKIE_NAME = 'emprega_admin_session';

function criarTokenAdmin() {
    const expiracao = Date.now() + (8 * 60 * 60 * 1000);
    const conteudo = `admin:${expiracao}`;
    const assinatura = crypto.createHmac('sha256', SESSION_SECRET).update(conteudo).digest('hex');
    return `${conteudo}:${assinatura}`;
}

function validarTokenAdmin(token) {
    if (!token) return false;

    const partes = token.split(':');
    if (partes.length !== 3) return false;

    const conteudo = `${partes[0]}:${partes[1]}`;
    const assinaturaEsperada = crypto.createHmac('sha256', SESSION_SECRET).update(conteudo).digest('hex');

    try {
        const assinaturaValida = crypto.timingSafeEqual(
            Buffer.from(partes[2], 'hex'),
            Buffer.from(assinaturaEsperada, 'hex')
        );
        return assinaturaValida && Number(partes[1]) > Date.now();
    } catch {
        return false;
    }
}

function lerCookie(req, nome) {
    const cookies = req.headers.cookie;
    if (!cookies) return null;

    const item = cookies.split(';').map(valor => valor.trim()).find(valor => valor.startsWith(`${nome}=`));
    return item ? decodeURIComponent(item.split('=').slice(1).join('=')) : null;
}

function exigirAdmin(req, res, next) {
    const token = lerCookie(req, COOKIE_NAME);
    if (!validarTokenAdmin(token)) {
        return res.status(401).json({ erro: 'Acesso administrativo não autorizado.' });
    }
    next();
}

app.post('/admin/login', (req, res) => {
    if (!ADMIN_PASSWORD) {
        return res.status(503).json({ erro: 'O acesso administrativo ainda não foi configurado no servidor.' });
    }

    const usuario = String(req.body?.usuario || '');
    const senha = String(req.body?.senha || '');

    const usuarioValido = usuario === ADMIN_USER;
    const senhaHash = crypto.createHash('sha256').update(senha).digest();
    const senhaEsperadaHash = crypto.createHash('sha256').update(ADMIN_PASSWORD).digest();
    const senhaValida = crypto.timingSafeEqual(senhaHash, senhaEsperadaHash);

    if (!usuarioValido || !senhaValida) {
        return res.status(401).json({ erro: 'Usuário ou senha incorretos.' });
    }

    const secure = process.env.NODE_ENV === 'production' ? '; Secure' : '';
    res.setHeader('Set-Cookie', `${COOKIE_NAME}=${encodeURIComponent(criarTokenAdmin())}; HttpOnly; Path=/; SameSite=Strict; Max-Age=${8 * 60 * 60}${secure}`);
    res.json({ mensagem: 'Login realizado com sucesso.' });
});

app.post('/admin/logout', (req, res) => {
    res.setHeader('Set-Cookie', `${COOKIE_NAME}=; HttpOnly; Path=/; SameSite=Strict; Max-Age=0`);
    res.json({ mensagem: 'Logout realizado.' });
});

app.get('/admin/session', (req, res) => {
    const token = lerCookie(req, COOKIE_NAME);
    res.json({ autenticado: validarTokenAdmin(token) });
});

// Liga o servidor (Porta dinâmica para o Railway ou padrão 3000 local)
const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
    console.log(`Servidor do Portal rodando na porta ${PORT}`);
});