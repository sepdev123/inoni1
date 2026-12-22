const jwt = require('jsonwebtoken');
const { runWithSchoolContext } = require('./schoolContext');
const { saveMark, hasClassSubjectAccess } = require('./gradingRoutes');
const { normalizeRole } = require('./accessControl');

function registerGradingSocket(io, { pool, jwtSecret }) {
    io.use(async (socket, next) => {
        try {
            if (!jwtSecret) throw new Error('Authentication is not configured.');
            const token = socket.handshake.auth?.token
                || String(socket.handshake.headers.authorization || '').replace(/^Bearer\s+/i, '');
            const user = jwt.verify(token, jwtSecret);
            user.role = normalizeRole(user.role);
            const schoolId = Number(user.schoolId ?? user.school_id);
            if (!['teacher', 'dos', 'school_admin', 'school_director'].includes(user.role)
                || !Number.isSafeInteger(schoolId) || schoolId <= 0) {
                throw new Error('A school-assigned academic account is required.');
            }
            socket.data.user = user;
            socket.data.schoolId = schoolId;
            next();
        } catch {
            next(new Error('Authentication failed. Sign in again to enter grades.'));
        }
    });

    io.on('connection', (socket) => {
        socket.on('join_gradebook', async (payload, acknowledge = () => {}) => {
            try {
                const classId = positiveInteger(payload?.classId);
                const subjectId = positiveInteger(payload?.subjectId);
                if (!classId || !subjectId) return acknowledge({ ok: false, error: 'Class and subject are required.' });
                const result = await withSocketSchoolContext(socket, async () => {
                    if (!(await hasClassSubjectAccess(pool, socket.data.user, socket.data.schoolId, classId, subjectId))) {
                        return { ok: false, error: 'You are not assigned to this class and subject.' };
                    }
                    return { ok: true };
                });
                if (!result.ok) return acknowledge(result);
                await socket.join(roomName(socket.data.schoolId, classId, subjectId));
                acknowledge({ ok: true });
            } catch (error) {
                acknowledge({ ok: false, error: error.message || 'Unable to join this gradebook.' });
            }
        });

        socket.on('save_mark', async (payload, acknowledge = () => {}) => {
            try {
                const result = await withSocketSchoolContext(socket, () => saveMark(
                    pool, socket.data.user, socket.data.schoolId, payload,
                ));
                if (result.error) return acknowledge({ ok: false, error: result.error, status: result.status });
                const mark = result.mark;
                const room = roomName(socket.data.schoolId, mark.classId, mark.subjectId);
                socket.to(room).emit('mark_saved', { mark, savedBy: Number(socket.data.user.sub) });
                acknowledge({ ok: true, mark, requestId: payload.requestId || null });
            } catch (error) {
                console.error(`[FKAMS grading socket] Mark save failed for user ${socket.data.user.sub}: ${error.message}`);
                acknowledge({ ok: false, error: 'Unable to save this mark. It remains queued on this device.' });
            }
        });
    });
}

function withSocketSchoolContext(socket, operation) {
    return runWithSchoolContext({
        schoolId: socket.data.schoolId,
        userId: Number(socket.data.user.sub),
        authenticated: true,
    }, operation);
}

function roomName(schoolId, classId, subjectId) {
    return `school:${schoolId}:class:${classId}:subject:${subjectId}`;
}

function positiveInteger(value) {
    const number = Number(value);
    return Number.isSafeInteger(number) && number > 0 ? number : null;
}

module.exports = { registerGradingSocket, roomName };
