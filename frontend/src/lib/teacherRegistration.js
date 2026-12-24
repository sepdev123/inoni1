export function buildTeacherRegistrationPayload(form) {
    return {
        fullName: form.fullName.trim(),
        username: form.username.trim(),
        email: form.email.trim(),
        phone: form.phone.trim(),
        password: form.password,
        repassword: form.repassword,
        gender: form.gender,
        birthday: form.birthday,
        diplomaKey: form.diplomaKey.trim(),
    };
}
