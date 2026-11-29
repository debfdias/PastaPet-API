import request from "supertest";
import { app } from "../server";
import { prisma } from "./setup";
import jwt from "jsonwebtoken";
import { PetType, PetGender } from "../generated/prisma/client";
import bcrypt from "bcryptjs";

function tokenFor(user: { id: string; email: string }) {
  return jwt.sign(
    { userId: user.id, email: user.email },
    process.env.JWT_SECRET || "test-secret",
    { expiresIn: "1h" }
  );
}

describe("Audit log", () => {
  let petId = "";
  let memberId = "";
  let ownerToken = "";
  let memberToken = "";

  beforeEach(async () => {
    const password = await bcrypt.hash("password123", 10);
    const owner = await prisma.user.create({
      data: { email: "owner@example.com", password, fullName: "Owner" },
    });
    const member = await prisma.user.create({
      data: { email: "member@example.com", password, fullName: "Member" },
    });
    memberId = member.id;

    const pet = await prisma.pet.create({
      data: {
        name: "Rex",
        type: PetType.DOG,
        breed: "Lab",
        dob: new Date("2020-01-01"),
        weight: 10,
        gender: PetGender.MALE,
        userId: owner.id,
      },
    });
    petId = pet.id;

    await prisma.collaborator.create({
      data: {
        ownerId: owner.id,
        invitedEmail: member.email,
        memberId: member.id,
        status: "ACCEPTED",
        acceptedAt: new Date(),
      },
    });

    ownerToken = tokenFor(owner);
    memberToken = tokenFor(member);
  });

  it("records the actor (collaborator) and shows it in pet activity", async () => {
    // Member (collaborator) creates an exam on the owner's pet.
    const create = await request(app)
      .post("/api/exams")
      .set("Authorization", `Bearer ${memberToken}`)
      .send({ petId, title: "Raio-X", cause: "Tosse" });
    expect(create.status).toBe(201);

    // Owner views the pet's activity and sees who did it.
    const res = await request(app)
      .get(`/api/audit/pet/${petId}`)
      .set("Authorization", `Bearer ${ownerToken}`);
    expect(res.status).toBe(200);

    const entry = res.body.logs.find(
      (l: { entityType: string; action: string }) =>
        l.entityType === "Exam" && l.action === "CREATE"
    );
    expect(entry).toBeTruthy();
    expect(entry.summary).toBe("Raio-X");
    expect(entry.actor.id).toBe(memberId);
  });

  it("account activity includes the pet's records", async () => {
    await request(app)
      .post("/api/exams")
      .set("Authorization", `Bearer ${ownerToken}`)
      .send({ petId, title: "Hemograma", cause: "Check" });

    const res = await request(app)
      .get("/api/audit")
      .set("Authorization", `Bearer ${ownerToken}`);
    expect(res.status).toBe(200);
    expect(
      res.body.logs.some(
        (l: { entityType: string; summary: string }) =>
          l.entityType === "Exam" && l.summary === "Hemograma"
      )
    ).toBe(true);
  });
});
